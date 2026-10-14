import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';

// Test-only. No environment access, connection creation, server, or import-time DDL.
// The caller owns an idle, exclusive pg.Client in its guarded disposable runner.
const uuid = value => {
  assert.match(value ?? '', /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
  return value.toLowerCase();
};
export const SNAPSHOT_SQL = `SELECT jsonb_build_object(
  'profile', (SELECT to_jsonb(p) FROM public.profiles p WHERE id=$1::uuid),
  'settings', (SELECT to_jsonb(s) FROM public.trading_settings s WHERE user_id=$1::uuid),
  'trades', (SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.id),'[]'::jsonb) FROM public.trades t WHERE user_id=$1::uuid),
  'intents', (SELECT coalesce(jsonb_agg(to_jsonb(i) ORDER BY i.idempotency_key),'[]'::jsonb) FROM public.trade_execution_intents i WHERE user_id=$1::uuid),
  'audits', (SELECT coalesce(jsonb_agg(to_jsonb(a) ORDER BY a.id),'[]'::jsonb) FROM public.trade_audit_logs a WHERE user_id=$1::uuid)
) AS snapshot`;

export async function snapshotPaper(admin, userId) {
  const { rows } = await admin.query(SNAPSHOT_SQL, [uuid(userId)]);
  assert.equal(rows.length, 1);
  const s = rows[0].snapshot;
  assert.ok(s?.profile && s?.settings, 'Missing account is not an empty portfolio');
  assert.equal(s.profile.id, userId.toLowerCase());
  assert.equal(s.settings.user_id, userId.toLowerCase());
  for (const key of ['trades', 'intents', 'audits']) assert.ok(Array.isArray(s[key]));
  return s;
}

export function assertRollback(before, after) {
  // Includes full durable exchange_response receipts and daily quota/reset fields.
  assert.deepEqual(after, before, 'Atomic failure must restore account, trades, receipts, intents and audit');
}

export async function assertDisposableDatabase(admin, disposable, expectedDatabase = 'midas_ci') {
  assert.equal(disposable, true, 'Explicit disposable-runner attestation required');
  const p = admin?.connectionParameters;
  assert.ok(p && ['localhost', '127.0.0.1', '::1'].includes(p.host), 'Local client required');
  assert.equal(expectedDatabase, 'midas_ci', 'Only the fixed disposable runner is authorized');
  assert.equal(p.database, expectedDatabase, 'Exact disposable runner database required');
  assert.equal(Number(p.port), 5643, 'Keep the paper runner fixed port');
  assert.equal(p.ssl, false, 'No inherited remote/TLS configuration');
  assert.equal(typeof admin.connection?.once, 'function', 'pg ReadyForQuery evidence required');
  let status;
  const listener = message => { status = message.status; };
  admin.connection.once('readyForQuery', listener);
  let result;
  try {
    result = await admin.query(`SELECT current_database() AS database, host(inet_server_addr()) AS host,
      inet_server_port() AS port, pg_is_in_recovery() AS recovery`);
  } finally { admin.connection.removeListener('readyForQuery', listener); }
  assert.equal(status, 'I', 'Never commit a transaction already owned by the caller');
  const db = result.rows[0];
  assert.equal(db?.database, expectedDatabase);
  assert.ok(['127.0.0.1', '::1'].includes(db.host));
  assert.equal(db.port, 5643);
  assert.equal(db.recovery, false);
}

const CATALOG_SQL = `SELECT
  (SELECT count(*)::int FROM pg_trigger WHERE tgname=$1 AND NOT tgisinternal) AS triggers,
  (SELECT count(*)::int FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND p.proname=$1) AS functions`;

export function rollbackDdl({ userId, operationId, tradeId, stage, name }) {
  userId = uuid(userId);
  assert.match(name, /^t3_pm_[0-9a-f]{32}$/);
  assert.ok(['open_audit', 'open_receipt', 'close_audit'].includes(stage));
  const id = uuid(stage === 'close_audit' ? tradeId : operationId);
  const table = stage === 'open_receipt' ? 'trade_execution_intents' : 'trade_audit_logs';
  const predicate = stage === 'open_receipt'
    ? `NEW.idempotency_key='${id}'::uuid AND NEW.execution_mode='paper' AND NEW.purpose='open' AND NEW.status='confirmed'`
    : `NEW.action='${stage === 'close_audit' ? 'paper_closed' : 'paper_executed'}' AND NEW.details->>'${stage === 'close_audit' ? 'trade_id' : 'operation_id'}'='${id}'`;
  return {
    table,
    install: `CREATE FUNCTION public.${name}() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $fixture$
BEGIN
  IF NEW.user_id='${userId}'::uuid AND ${predicate} THEN
    RAISE EXCEPTION 'T3_PM_INJECTED_ATOMIC_FAILURE' USING ERRCODE='P0001';
  END IF;
  RETURN NEW;
END; $fixture$;
CREATE TRIGGER ${name} BEFORE INSERT ON public.${table} FOR EACH ROW EXECUTE FUNCTION public.${name}();`,
    remove: `DROP TRIGGER ${name} ON public.${table}; DROP FUNCTION public.${name}();`,
  };
}

/** The callback must make the real HTTP request on ANOTHER connection.
 * The trigger is committed before it runs. Faults and cleanup failures propagate.
 * No SET LOCAL "fault flag": settings here only bound DDL lock/time waits.
 */
export async function withRollbackFixture({ admin, disposable, expectedDatabase = 'midas_ci', ...target }, exercise) {
  assert.equal(typeof exercise, 'function');
  const name = 't3_pm_' + randomUUID().replaceAll('-', '');
  const ddl = rollbackDdl({ ...target, name });
  await assertDisposableDatabase(admin, disposable, expectedDatabase);
  const baseline = (await admin.query(CATALOG_SQL, [name])).rows[0];
  assert.deepEqual(baseline, { triggers: 0, functions: 0 }, 'Never replace an existing fixture');
  const before = await snapshotPaper(admin, target.userId);
  // Mark ownership BEFORE sending DDL/COMMIT: a lost reply requires catalog
  // reconciliation and cleanup, never an assumption that installation failed.
  let attempted = false, value, primaryError, cleanupError, restored = false;
  try {
    await admin.query('BEGIN');
    await admin.query("SET LOCAL lock_timeout='2s'; SET LOCAL statement_timeout='5s'");
    attempted = true;
    await admin.query(ddl.install);
    await admin.query('COMMIT');
    assert.deepEqual((await admin.query(CATALOG_SQL, [name])).rows[0], { triggers: 1, functions: 1 });
    value = await exercise({ before, name, stage: target.stage, committed: true });
    assertRollback(before, await snapshotPaper(admin, target.userId));
  } catch (error) { primaryError = error; }
  finally {
    try {
      // Harmless after COMMIT; mandatory after a failed DDL transaction.
      await admin.query('ROLLBACK');
      if (attempted) {
        const present = (await admin.query(CATALOG_SQL, [name])).rows[0];
        assert.ok([0, 1].includes(present.triggers) && [0, 1].includes(present.functions));
        await admin.query('BEGIN');
        await admin.query("SET LOCAL lock_timeout='2s'; SET LOCAL statement_timeout='5s'");
        // Exact random names owned by this invocation; no CASCADE/generic DROP.
        if (present.triggers) await admin.query(`DROP TRIGGER ${name} ON public.${ddl.table}`);
        if (present.functions) await admin.query(`DROP FUNCTION public.${name}()`);
        await admin.query('COMMIT');
      }
      assert.deepEqual((await admin.query(CATALOG_SQL, [name])).rows[0], baseline);
      assertRollback(before, await snapshotPaper(admin, target.userId));
      restored = true;
    } catch (error) {
      cleanupError = error;
      try { await admin.query('ROLLBACK'); } catch { /* Aggregate retains the cleanup failure. */ }
    }
  }
  if (primaryError && cleanupError) throw new AggregateError([primaryError, cleanupError], 'HTTP fixture failed; restoration NOT PROVEN');
  if (cleanupError) throw new AggregateError([cleanupError], 'Fixture restoration NOT PROVEN');
  if (primaryError) throw primaryError;
  assert.equal(restored, true);
  return { value, restored, name, stage: target.stage };
}

export function assertRefusal(before, after) {
  assert.deepEqual(after.profile, before.profile);
  assert.deepEqual(after.settings, before.settings);
  assert.deepEqual(after.trades, before.trades);
  assert.deepEqual(after.intents, before.intents);
  const old = new Map(before.audits.map(a => [a.id, a]));
  for (const audit of before.audits) assert.deepEqual(after.audits.find(a => a.id === audit.id), audit);
  const extra = after.audits.filter(a => !old.has(a.id));
  assert.ok(extra.length <= 1 && extra.every(a => a.action === 'blocked_by_simulation'), 'A refusal audit is allowed, a business execution audit is not');
}

function unchangedRows(before, after, key) {
  for (const item of before[key]) assert.deepEqual(after[key].find(a => a.id === item.id), item);
}

export function assertOpenOnce(before, after, intent) {
  assert.deepEqual(after.settings, before.settings);
  const accountFields = profile => Object.fromEntries(Object.entries(profile)
    .filter(([key]) => !['daily_trades_used', 'updated_at'].includes(key)));
  assert.deepEqual(accountFields(after.profile), accountFields(before.profile));
  assert.equal(after.trades.length, before.trades.length + 1);
  assert.equal(after.intents.length, before.intents.length + 1);
  assert.equal(after.audits.length, before.audits.length + 1);
  unchangedRows(before, after, 'trades'); unchangedRows(before, after, 'audits');
  for (const row of before.intents) assert.deepEqual(after.intents.find(i => i.idempotency_key === row.idempotency_key), row);
  assert.equal(after.profile.daily_trades_used, before.profile.daily_trades_used + 1);
  assert.equal(after.profile.daily_trades_reset_at, before.profile.daily_trades_reset_at, 'Prepare a current quota window, not a midnight-boundary fixture');
  const receipts = after.intents.filter(i => i.idempotency_key === intent.operation_id);
  assert.equal(receipts.length, 1);
  const ledger = receipts[0], receipt = ledger.exchange_response;
  assert.equal(ledger.user_id, before.profile.id); assert.equal(ledger.status, 'confirmed');
  assert.equal(ledger.execution_mode, 'paper'); assert.equal(ledger.purpose, 'open');
  assert.deepEqual(ledger.request_payload.decision.manual_intent, Object.fromEntries(Object.entries(intent).filter(([key]) => key !== 'operation_id')));
  const trade = after.trades.find(t => t.id === ledger.trade_id);
  assert.ok(trade); assert.equal(trade.user_id, before.profile.id); assert.equal(trade.is_paper_trade, true);
  assert.equal(trade.status, 'open'); assert.equal(trade.exchange_order_id, 'PAPER-' + intent.operation_id);
  assert.equal(trade.pair, intent.pair); assert.equal(trade.side, intent.side);
  // F01 already delivered in fixtures-c6d1764, with the existing raw quote 100.
  for (const [key, value] of Object.entries({ entry_price: 100.05, quantity: 1, quote_amount: 100.05, fees: 0.10005, stop_loss: 98, take_profit: 104 })) assert.equal(Number(trade[key]), value, key);
  assert.equal(receipt.trade_id, trade.id); assert.equal(receipt.operation_id, intent.operation_id);
  assert.equal(receipt.success, true); assert.equal(receipt.audit_status, 'recorded');
  assert.equal(receipt.state, 'paper_executed'); assert.equal(receipt.is_paper, true);
  assert.equal(receipt.order_id, trade.exchange_order_id); assert.equal(receipt.error, null);
  assert.ok(Number.isFinite(receipt.timestamp) && receipt.timestamp >= 0);
  assert.equal(receipt.slippage_pct, .05);
  assert.equal(receipt.executed_quantity, 1); assert.equal(receipt.executed_price, 100.05); assert.equal(receipt.fees, .10005);
  assert.equal(after.audits.filter(a => a.user_id === before.profile.id && a.action === 'paper_executed' && a.details?.operation_id === intent.operation_id && a.details?.trade_id === trade.id).length, 1);
  return trade;
}

export function assertCloseOnce(before, after, tradeId) {
  assert.equal(after.trades.length, before.trades.length);
  assert.deepEqual(after.intents, before.intents, 'Opening receipt remains unchanged after closing');
  // The account mutex UPDATE legitimately fires profiles_updated_at (001).
  const account = p => Object.fromEntries(Object.entries(p).filter(([key]) => key !== 'updated_at'));
  assert.deepEqual(account(after.profile), account(before.profile), 'Close preserves every quota and authority field');
  assert.deepEqual(after.settings, before.settings);
  const initial = before.trades.find(t => t.id === tradeId), closed = after.trades.find(t => t.id === tradeId);
  assert.equal(initial?.status, 'open'); assert.equal(closed?.status, 'closed');
  assert.equal(closed.user_id, before.profile.id); assert.equal(closed.is_paper_trade, true);
  assert.equal(closed.pnl_basis, 'gross'); assert.equal(closed.close_reason, 'manual');
  assert.ok(Number.isFinite(Date.parse(closed.closed_at)));
  for (const key of ['entry_price', 'quantity', 'quote_amount', 'exchange_order_id', 'pair', 'side']) assert.equal(closed[key], initial[key]);
  assert.equal(Number(initial.entry_price), 100.05); assert.equal(Number(initial.quantity), 1); assert.equal(Number(initial.fees), .10005);
  assert.equal(Number(closed.exit_price), 100); assert.equal(Number(closed.pnl), -.05);
  assert.equal(Number(closed.fees), .20005, 'Entry .10005 + exit .1, once');
  assert.equal(Math.round((Number(closed.pnl) - Number(closed.fees)) * 1e8), -25005000);
  for (const trade of before.trades.filter(t => t.id !== tradeId)) assert.deepEqual(after.trades.find(t => t.id === trade.id), trade);
  unchangedRows(before, after, 'audits'); assert.equal(after.audits.length, before.audits.length + 1);
  assert.equal(after.audits.filter(a => a.user_id === before.profile.id && a.action === 'paper_closed' && a.details?.trade_id === tradeId).length, 1);
  return closed;
}

// In-memory fixtures for cases.test.mjs only. Calling this factory never opens
// a connection. Its modelAdmin must NEVER be supplied to an integrated case.
export function createPaperFixtureModel() {
  const A = 'a0000000-0000-4000-8000-000000000001';
  const B = 'b0000000-0000-4000-8000-000000000002';
  const OP = 'c0000000-0000-4000-8000-000000000003';
  const TRADE = 'd0000000-0000-4000-8000-000000000004';
  const clone = structuredClone;
  const intent = { operation_id: OP, pair: 'BTC/USDT', side: 'buy', quoteAmount: 100.05, stopLossPct: 2, takeProfitPct: 4 };
  const target = { userId: A, otherUserId: B, mutation: 'open', intent, tradeId: TRADE, beforeTotal: 10000, restoreToken: 'fixture-A' };
  const before = () => ({
    profile: { id: A, plan: 'pro', daily_trades_used: 1, daily_trades_reset_at: '2026-10-15T00:00:00Z', updated_at: '2026-10-14T11:59:58Z' },
    settings: { user_id: A, paper_capital: 10000 },
    trades: [{ id: 'older-trade', user_id: A, status: 'closed', fees: .2, pnl: 1, pnl_basis: 'gross' }],
    intents: [{ idempotency_key: 'older-op', exchange_response: { timestamp: 123, order_id: 'older' } }],
    audits: [{ id: 'older-audit', user_id: A, action: 'paper_closed' }],
  });
  function opened() {
    const s = before(); s.profile.daily_trades_used++; s.profile.updated_at = '2026-10-14T11:59:59Z';
    s.trades.push({ id: TRADE, user_id: A, is_paper_trade: true, status: 'open', pair: 'BTC/USDT', side: 'buy',
      entry_price: 100.05, quantity: 1, quote_amount: 100.05, fees: .10005, stop_loss: 98, take_profit: 104,
      exchange_order_id: 'PAPER-' + OP });
    s.intents.push({ user_id: A, idempotency_key: OP, trade_id: TRADE, status: 'confirmed', execution_mode: 'paper', purpose: 'open',
      request_payload: { decision: { manual_intent: { pair: 'BTC/USDT', side: 'buy', quoteAmount: 100.05, stopLossPct: 2, takeProfitPct: 4 } } },
      exchange_response: { success: true, trade_id: TRADE, operation_id: OP, order_id: 'PAPER-' + OP, is_paper: true,
        state: 'paper_executed', audit_status: 'recorded', executed_quantity: 1, executed_price: 100.05, fees: .10005,
        slippage_pct: .05, timestamp: 1791936000000, error: null } });
    s.audits.push({ id: 'open-audit', user_id: A, action: 'paper_executed', details: { operation_id: OP, trade_id: TRADE } });
    return s;
  }
  function closed() {
    const s = opened(); s.profile.updated_at = '2026-10-14T12:00:00Z'; Object.assign(s.trades[1], { status: 'closed', exit_price: 100, pnl: -.05, fees: .20005,
      pnl_basis: 'gross', close_reason: 'manual', closed_at: '2026-10-14T12:00:00Z' });
    s.audits.push({ id: 'close-audit', user_id: A, action: 'paper_closed', details: { trade_id: TRADE } });
    return s;
  }
  function unknown(t = target) {
    return { confirmation: false, uncertainId: t.mutation === 'open' ? OP : TRADE, manualRecoveryAvailable: true,
      automaticMutations: 0, portfolioState: 'previous_verified', displayedTotal: t.beforeTotal };
  }
  function request(t = target) {
    return { method: 'POST', userId: A, path: t.mutation === 'open' ? '/api/paper/trades' : `/api/paper/trades/${TRADE}/close`,
      body: t.mutation === 'open' ? clone(intent) : {} };
  }
  function recovered(t = target, replayed = true) {
    const body = t.mutation === 'open' ? { ...opened().intents[1].exchange_response, ...(replayed ? { replayed: true } : {}) }
      : { trade: closed().trades[1], replayed: true, actions: [], is_paper: true, price_basis: 'public_observation_simulation' };
    return { request: request(t), response: { status: replayed ? 200 : 201, body }, ui: { confirmation: true, currentUserId: A } };
  }
  function late(t = target, transition = 'switch_to_b') {
    return { transport: { method: 'POST', path: request(t).path, outcome: 'DELIVERED_AFTER_RELEASE' }, browserReceived: true,
      committedAt: 1, identityChangedAt: 2, deliveredAt: 3, browserReceivedAt: 4, responseStatus: t.mutation === 'open' ? 201 : 200,
      requestUserId: A, requestCount: 1, automaticMutations: 0, confirmationForA: false, visibleATradeIds: [],
      currentUserId: transition === 'switch_to_b' ? B : null, pendingOwnerId: A, pendingId: t.mutation === 'open' ? OP : TRADE,
      refreshRequests: 0, authenticatedProbeStatus: 401, authExpired: true };
  }

  // Model only the driver's transaction/catalog lifecycle. This is deliberately
  // not a SQL engine, HTTP server, concurrency proof, or a PostgreSQL integration.
  function modelAdmin(options = {}) {
    const connection = new EventEmitter(), calls = [];
    const state = { snapshot: before(), committed: { triggers: 0, functions: 0 }, tx: null, commits: 0 };
    const admin = { connection, connectionParameters: { host: '127.0.0.1', database: 'midas_ci', port: 5643, ssl: false },
      async query(sql, params) {
        calls.push({ sql, params });
        if (sql.includes('current_database()')) {
          connection.emit('readyForQuery', { status: options.busy ? 'T' : 'I' });
          return { rows: [{ database: 'midas_ci', host: '127.0.0.1', port: 5643, recovery: false, ...options.server }] };
        }
        if (sql === SNAPSHOT_SQL) return { rows: [{ snapshot: clone(state.snapshot) }] };
        if (sql.includes('FROM pg_trigger')) return { rows: [clone(state.tx ?? state.committed)] };
        if (sql === 'BEGIN') state.tx = clone(state.committed);
        else if (sql === 'ROLLBACK') state.tx = null;
        else if (sql === 'COMMIT') {
          state.committed = state.tx; state.tx = null; state.commits++;
          if (options.lostCommit && state.commits === 1) throw new Error('Lost installation COMMIT response');
        } else if (sql.startsWith('CREATE FUNCTION')) {
          if (options.ddlFailure) throw new Error('DDL rejected');
          state.tx = { triggers: 1, functions: 1 };
        } else if (sql.startsWith('DROP TRIGGER')) {
          if (options.cleanupFailure) throw new Error('Cleanup rejected');
          state.tx.triggers = 0;
        } else if (sql.startsWith('DROP FUNCTION')) state.tx.functions = 0;
        else assert.ok(sql.startsWith('SET LOCAL lock_timeout='), 'Unexpected SQL in lifecycle model');
        return { rows: [] };
      } };
    return { admin, state, calls };
  }
  return { A, B, OP, TRADE, clone, intent, target, before, opened, closed, unknown, request, recovered, late, modelAdmin };
}
