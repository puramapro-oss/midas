import assert from 'node:assert/strict';
import { Pool } from 'pg';
import { PostgresAccountDemoLedger } from '../../src/lib/live-execution/account-scope-postgres';
import { accountLedgerKey } from '../../src/lib/live-execution/account-scope';
import { executeAccountDemoIntent } from '../../src/lib/live-execution/engine';
import type { AccountDemoAdapter, DemoAccountAuthorization } from '../../src/lib/live-execution/account-demo';
import type { ExecutionAccountScope, LiveExecutionIntent, ProviderReceipt } from '../../src/lib/live-execution/types';

export async function run(migration: string) {
  const pool = new Pool({ host: '127.0.0.1', user: 'postgres', database: 'postgres', max: 8 });
  const checks: string[] = [];
  const check = (name: string) => checks.push(name);
  const owner = '00000000-0000-4000-8000-000000000001';
  const scope: ExecutionAccountScope = { ownerId: owner, provider: 'metaapi', accountId: 'demo-a', environment: 'demo' };
  const other = { ...scope, accountId: 'demo-b' };
  const time = Date.now();
  const environment = { LIVE_TRADING_ENABLED: 'false', MIDAS_D2_DECISION: 'A', NIYAMA_LIVE_EXECUTION: 'DENIED' };
  const limits = { maxOrderNotional: 100, maxExposure: 200, maxDailyLoss: 10, maxOpenPositions: 2,
    maxLeverage: 1, maxDataAgeMs: 1000, maxSpreadBps: 10, maxSlippageBps: 10 };
  const market = { marketObservedAt: time, referencePrice: 100, tradingPermission: 'enabled' as const, withdrawalsEnabled: false,
    quantityMultiplier: 1, observedSpreadBps: 1, estimatedSlippageBps: 1 };
  const auth = (accountScope: ExecutionAccountScope): DemoAccountAuthorization => ({ accountScope, reference: 'fixture-demo-only',
    issuedAt: time - 1000, expiresAt: time + 100000, maxOpeningOrders: 1, maxVolume: 0.01 });
  const make = (accountScope = scope) => new PostgresAccountDemoLedger(pool, accountScope, market, environment, () => time);
  const intent: LiveExecutionIntent = { accountScope: scope, ownerId: owner, credentialOwnerId: owner, provider: 'metaapi',
    idempotencyKey: 'demo-open-0001', symbol: 'ETHUSD', side: 'buy', type: 'market', quantity: 0.01,
    expectedPrice: 100, stopLoss: 90, takeProfit: 120 };
  const fill: ProviderReceipt = { providerOrderId: 'demo-order', providerPositionId: 'demo-position',
    clientOrderId: intent.idempotencyKey, status: 'filled', filledQuantity: 0.01, averagePrice: 100, fees: 0.01, observedAt: time };
  let submissions = 0, modifications = 0;
  const adapter: AccountDemoAdapter = { accountScope: scope,
    async submit(value) { submissions++; return value.operation === 'close' ? { ...fill, providerOrderId: 'demo-close', averagePrice: 95 } : fill; },
    async reconcile() { return fill; },
    async modifyProtection(value) { modifications++; return { positionId: value.providerPositionId!, stopLoss: value.stopLoss, takeProfit: value.takeProfit }; } };
  try {
    await pool.query(`CREATE SCHEMA auth; CREATE SCHEMA midas;
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
      GRANT USAGE ON SCHEMA midas TO anon,authenticated,service_role;
      ALTER DEFAULT PRIVILEGES IN SCHEMA midas GRANT ALL ON TABLES TO anon,authenticated,service_role;
      ALTER DEFAULT PRIVILEGES IN SCHEMA midas GRANT ALL ON SEQUENCES TO anon,authenticated,service_role;
      CREATE TABLE auth.users(id uuid PRIMARY KEY);
      INSERT INTO auth.users VALUES ('${owner}');
      CREATE TABLE public.system_settings(id int PRIMARY KEY,trading_halted boolean NOT NULL);
      INSERT INTO public.system_settings VALUES (1,false);
      CREATE TABLE midas.user_risk_settings(user_id uuid,provider text,emergency_stop boolean);
      INSERT INTO midas.user_risk_settings VALUES ('${owner}','metaapi',true);
      CREATE TABLE midas.live_positions(user_id uuid,provider text,position jsonb);
      INSERT INTO midas.live_positions VALUES ('${owner}','metaapi','{"realTicket":"untouched","loss":42}');`);
    const realBefore = (await pool.query("SELECT row_to_json(t) AS value FROM midas.live_positions t")).rows;
    await pool.query(migration); check('additive migration applies on native PostgreSQL');
    for (const s of [scope, other]) await pool.query(`INSERT INTO midas.demo_execution_accounts
      (owner_id,provider,account_id,emergency_stop,limits,ceilings,execution_authorization) VALUES ($1,$2,$3,$4,$5,$5,$6)`,
    [owner, 'metaapi', s.accountId, s === other, limits, auth(s)]);
    const store = make();
    const execute = async (value = intent, ledger = store, executionAdapter = adapter) => {
      const snapshot = await ledger.admission(value.symbol);
      return executeAccountDemoIntent({ ...snapshot, intent: value, ledger, adapter: executionAdapter, environment });
    };
    await pool.query('UPDATE public.system_settings SET trading_halted=true');
    assert.equal((await execute()).reason, 'KILL_SWITCH_NOT_CLEAR'); assert.equal(submissions, 0);
    await assert.rejects(store.prepare(accountLedgerKey(intent), intent), /ACCOUNT_OR_GLOBAL_STOP_ACTIVE/);
    check('global halt blocks kernel and durable admission');
    await pool.query('UPDATE public.system_settings SET trading_halted=false');
    const bIntent = { ...intent, accountScope: other };
    assert.equal((await execute(bIntent, make(other), { ...adapter, accountScope: other })).reason, 'USER_EMERGENCY_STOP_ACTIVE');
    check('demo-b stop independent of demo-a');
    assert.equal((await execute()).state, 'confirmed'); assert.equal(submissions, 1);
    check('demo open and native-protection receipt simulated through real durable kernel');
    const key = accountLedgerKey(intent);
    assert.equal((await store.prepare(key, intent)).inserted, false);
    await store.mark(key, 'confirmed', fill);
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM midas.demo_execution_positions')).rows[0].n, 1);
    assert.equal((await pool.query('SELECT loss FROM midas.demo_execution_losses')).rows[0].loss, 0.01);
    check('jsonb replay and repeated fill do not duplicate position or fees');
    await assert.rejects(store.prepare(key, { ...intent, takeProfit: 121 }), /IDEMPOTENCY_PAYLOAD_MISMATCH/);
    check('same key with changed payload rejected');
    const change = { ...intent, idempotencyKey: 'demo-modify-0001', providerPositionId: 'demo-position', stopLoss: 95, takeProfit: 125 };
    const futureChange = { ...change, idempotencyKey: 'demo-modify-future' };
    await pool.query(`INSERT INTO midas.demo_execution_commands (owner_id,provider,account_id,durable_key,intent,state)
      VALUES ($1,'metaapi','demo-a',$2,$3,'prepared')`, [owner, `modify:${accountLedgerKey(futureChange)}`, futureChange]);
    const futureMarket = new PostgresAccountDemoLedger(pool, scope, { ...market, marketObservedAt: time + 1 }, environment, () => time);
    assert.equal((await futureMarket.mutationGuard(futureChange)).authorizationValid, false);
    const missingMarket = new PostgresAccountDemoLedger(pool, scope, { ...market, marketObservedAt: NaN }, environment, () => time);
    assert.equal((await missingMarket.mutationGuard(futureChange)).authorizationValid, false);
    await pool.query('DELETE FROM midas.demo_execution_commands WHERE durable_key=$1', [`modify:${accountLedgerKey(futureChange)}`]);
    check('future and non-finite market time refuse protection mutation');
    assert.equal((await store.modifyProtection(change, adapter)).state, 'confirmed');
    assert.equal((await store.modifyProtection(change, adapter)).replayed, true); assert.equal(modifications, 1);
    check('protection modification scoped durable idempotency');
    await assert.rejects(make(other).modifyProtection({ ...change, accountScope: other }, { ...adapter, accountScope: other }));
    check('foreign account cannot modify demo-a position');
    const close: LiveExecutionIntent = { ...intent, operation: 'close', side: 'sell', closeMode: 'full',
      providerPositionId: 'demo-position', idempotencyKey: 'demo-close-0001' };
    assert.equal((await execute(close)).state, 'confirmed');
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM midas.demo_execution_positions')).rows[0].n, 0);
    const loss = (await pool.query('SELECT loss FROM midas.demo_execution_losses WHERE account_id=$1', ['demo-a'])).rows[0].loss;
    assert.ok(Math.abs(loss - 0.07) < 1e-9); check('scoped close reconciles position and realized loss plus fees');
    assert.equal((await store.admission('ETHUSD')).risk.positionSignedQuantity, 0);
    assert.equal((await make(other).admission('ETHUSD')).risk.dailyLoss, 0);
    check('positions and losses never leak to demo-b');
    const newOpen = { ...intent, idempotencyKey: 'demo-open-0002' };
    await assert.rejects(store.prepare(accountLedgerKey(newOpen), newOpen), /DEMO_OPENING_BUDGET_EXHAUSTED/);
    check('one-opening authorization budget cannot be reset by new idempotency key');
    await pool.query("UPDATE midas.demo_execution_accounts SET emergency_stop=false WHERE account_id='demo-b'");
    const bStore = make(other), bKey = accountLedgerKey(bIntent);
    const results = await Promise.all(Array.from({ length: 12 }, () => bStore.prepare(bKey, bIntent)));
    assert.equal(results.filter(result => result.inserted).length, 1); check('12 concurrent prepares admit one scoped order');
    await bStore.mark(bKey, 'unknown');
    const restarted = make(other);
    assert.equal((await restarted.prepare(bKey, bIntent)).record.state, 'unknown');
    await assert.rejects(restarted.prepare(accountLedgerKey({ ...bIntent, idempotencyKey: 'second-b-key' }), { ...bIntent, idempotencyKey: 'second-b-key' }), /ACCOUNT_SYMBOL_OUTCOME_UNRESOLVED/);
    await assert.rejects(restarted.mark(bKey, 'prepared'), /EXECUTION_STATE_REGRESSION/);
    check('worker restart retains unknown intent and blocks replacement/reprepare');
    await assert.rejects(store.mark(bKey, 'unknown'), /EXECUTION_ACCOUNT_MISMATCH/);
    check('foreign durable key cannot update another account');
    const scopeC = { ...scope, accountId: 'demo-c' };
    await pool.query(`INSERT INTO midas.demo_execution_accounts (owner_id,provider,account_id,emergency_stop,limits,ceilings,execution_authorization)
      VALUES ($1,'metaapi','demo-c',false,$2,$2,$3)`, [owner, limits, auth(scopeC)]);
    const cStore = make(scopeC), cIntent = { ...intent, accountScope: scopeC };
    await cStore.prepare(accountLedgerKey(cIntent), cIntent);
    assert.equal((await cStore.mutationGuard(cIntent)).authorizationValid, true);
    const stale = new PostgresAccountDemoLedger(pool, scopeC, market, environment, () => time + 2000);
    assert.equal((await stale.mutationGuard(cIntent)).authorizationValid, false);
    check('prepared reservation counted once and stale quote blocks mutation');
    await pool.query(`UPDATE midas.demo_execution_accounts SET limits=jsonb_set(limits,'{maxOrderNotional}','0.5') WHERE account_id='demo-c'`);
    assert.equal((await cStore.mutationGuard(cIntent)).authorizationValid, false);
    await pool.query(`UPDATE midas.demo_execution_accounts SET limits=$1 WHERE account_id='demo-c'`, [limits]);
    check('lowered account ceiling rechecked immediately before mutation');
    await assert.rejects(cStore.mark(accountLedgerKey(cIntent), 'confirmed'), /INVALID_PROVIDER_STATE/);
    await assert.rejects(cStore.mark(accountLedgerKey(cIntent), 'confirmed', { ...fill, filledQuantity: 1 }), /INVALID_PROVIDER_(FILL|STATE)/);
    assert.equal((await cStore.prepare(accountLedgerKey(cIntent), cIntent)).record.state, 'prepared');
    check('invalid settlement rolls back atomically');
    const client = await pool.connect();
    try {
      await client.query('SET ROLE authenticated');
      await assert.rejects(client.query('SELECT * FROM midas.demo_execution_accounts'), /permission denied/);
      await client.query('RESET ROLE'); await client.query('SET ROLE service_role');
      await assert.rejects(client.query("UPDATE midas.demo_execution_events SET event='{}'"), /permission denied/);
      await assert.rejects(client.query("DELETE FROM midas.demo_execution_events"), /permission denied/);
      await assert.rejects(client.query("SELECT setval('midas.demo_execution_events_id_seq',1)"), /permission denied/);
    } finally { await client.query('RESET ROLE'); client.release(); }
    check('browser ACL/RLS and append-only service audit');
    assert.deepEqual((await pool.query('SELECT row_to_json(t) AS value FROM midas.live_positions t')).rows, realBefore);
    assert.equal((await pool.query('SELECT emergency_stop FROM midas.user_risk_settings')).rows[0].emergency_stop, true);
    check('real positions and personal emergency stop byte-for-byte preserved');
    return { status: 'PASS', checks, count: checks.length, providerRequests: 0, brokerOrders: 0,
      productionWrites: 0, fixtureGlobalHaltChangesOnly: true };
  } finally { await pool.end(); }
}
