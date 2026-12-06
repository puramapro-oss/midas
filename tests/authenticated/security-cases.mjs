// T2-SEC-626. Import is inert. Run only inside T1's existing disposable harness.
// No Auth service, browser, listener, token, build or SQL policy is created here.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { readFile, readdir, realpath, lstat } from 'node:fs/promises';
import path from 'node:path';

export const SECURITY_BASE = '626a02c065a9d675130a9075d64363fb38e76d90';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const post = body => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const openBody = () => ({ operation_id: randomUUID(), pair: 'BTC/USDT', side: 'buy', quoteAmount: 100, stopLossPct: 2, takeProfitPct: 5 });

function ready(condition, capability) {
  if (!condition) {
    const error = new Error(`PRECONDITION_NOT_READY: ${capability}`);
    error.code = 'PRECONDITION_NOT_READY';
    throw error;
  }
}

/** Extension to {page,backend,fixtures,redis,row,call,barrier}:
 * security.disposable=true; actors.{A,B,Free}={id,call,rest}.
 * A/B are DISTINCT ordinary Pro users; Free is ordinary Free. call is the
 * existing cookie-bound application transport, separately bound per actor.
 * rest(resource,options) binds backend.request to that actor's real Auth token
 * on the Node side, NEVER to serviceKey. No tokens go to this module/browser.
 * backtestBody uses T1/T4's existing complete historical fixture.
 * withProfileUnavailable(id,callback) must inject a scoped, real storage error,
 * visible to HTTP, and restore it in finally (T1 wiring, no response mock).
 */
function context(ctx, labels = ['A', 'B']) {
  const parameters = ctx.backend?.admin?.connectionParameters;
  ready(ctx.security?.disposable === true && parameters?.host === '127.0.0.1' &&
    parameters.port === 5643 && parameters.database === 'midas_ci', 'existing local disposable PostgreSQL');
  ready(typeof ctx.backend.admin.query === 'function', 'backend.admin.query');
  ready(ctx.row && typeof ctx.row === 'object', 'row evidence sink');
  const actors = labels.map(label => {
    const actor = ctx.security.actors?.[label];
    ready(uuid.test(actor?.id ?? '') && typeof actor.call === 'function', `actor ${label}: real cookie-bound call`);
    return actor;
  });
  ready(new Set(actors.map(actor => actor.id.toLowerCase())).size === actors.length, 'distinct actor identities');
  return actors;
}

// Full relevant SQL rows, including receipt payloads, detect equal-count rewrites.
// Deliberate refusal audits may be appended; successful execution audits may not.
const snapshotSql = `/* T2_SECURITY_SNAPSHOT */
SELECT jsonb_build_object(
 'profile', (SELECT jsonb_build_object('id',id,'plan',plan,'role',role,
   'daily_trades_used',daily_trades_used,'daily_trades_reset_at',daily_trades_reset_at)
   FROM public.profiles WHERE id=$1::uuid),
 'settings', (SELECT to_jsonb(s) FROM public.trading_settings s WHERE user_id=$1::uuid),
 'trades', (SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY id),'[]'::jsonb) FROM public.trades t WHERE user_id=$1::uuid),
 'intents', (SELECT coalesce(jsonb_agg(to_jsonb(i) ORDER BY id),'[]'::jsonb) FROM public.trade_execution_intents i WHERE user_id=$1::uuid),
 'executions', (SELECT coalesce(jsonb_agg(to_jsonb(a) ORDER BY id),'[]'::jsonb) FROM public.trade_audit_logs a
   WHERE user_id=$1::uuid AND action IN ('paper_executed','paper_closed'))
) AS state`;

async function snapshot(ctx, actors, initial = false) {
  const states = {};
  for (const actor of actors) {
    const result = await ctx.backend.admin.query(snapshotSql, [actor.id]);
    const state = result.rows?.[0]?.state;
    const check = initial ? ready : assert.ok;
    check(state?.profile?.id === actor.id && state.profile.role === 'user', 'ordinary server profile');
    check(state.profile.plan === (actor === ctx.security.actors.Free ? 'free' : 'pro'), 'server fixture plan');
    for (const key of ['trades', 'intents', 'executions']) ready(Array.isArray(state[key]), `SQL ${key}`);
    states[actor.id] = state;
  }
  return states;
}

function counts(states) {
  return Object.fromEntries(Object.entries(states).map(([id, state]) => [id, {
    trades: state.trades.length, intents: state.intents.length,
    receipts: state.intents.filter(intent => intent.exchange_response != null).length,
    executions: state.executions.length, dailyUsed: state.profile.daily_trades_used,
  }]));
}

function same(actual, expected, message) {
  // Assertions never dump SQL rows, response bodies, or connector credentials.
  assert.ok(isDeepStrictEqual(actual, expected), message);
}

function record(ctx, id, evidence = {}) {
  ctx.row.security ??= { base: SECURITY_BASE, checks: [] };
  ctx.row.security.checks.push({ id, status: 'PASS', ...evidence });
}

function privateResponse(response) {
  assert.match(response.cache ?? '', /private/);
  assert.match(response.cache ?? '', /no-store/);
}

function noResource(response, tradeId) {
  assert.ok(!JSON.stringify(response.body).includes(tradeId), 'Foreign trade UUID leaked');
  assert.notEqual(response.body?.success, true, 'Unexpected execution success');
}

function receipt(response, request) {
  assert.equal(response.status, 201, 'Positive paper fixture must execute through HTTP');
  const body = response.body;
  assert.ok(uuid.test(body?.trade_id ?? ''), 'Complete paper receipt required');
  assert.equal(body.operation_id, request.operation_id); assert.equal(body.order_id, `PAPER-${request.operation_id}`);
  assert.equal(body.success, true); assert.equal(body.is_paper, true);
  assert.equal(body.state, 'paper_executed'); assert.equal(body.audit_status, 'recorded');
  for (const key of ['executed_price', 'executed_quantity', 'fees', 'timestamp']) {
    assert.ok(Number.isFinite(body[key]) && body[key] > 0, `Receipt ${key}`);
  }
  privateResponse(response);
  return body;
}

export async function crossAccountUuidCase(ctx) {
  const [a, b] = context(ctx);
  ready(typeof a.rest === 'function' && typeof b.rest === 'function', 'actor-bound local PostgREST');
  const before = await snapshot(ctx, [a, b], true);
  const requestA = openBody(), requestB = openBody();
  const openedA = receipt(await a.call('/api/paper/trades', post(requestA)), requestA);
  const openedB = receipt(await b.call('/api/paper/trades', post(requestB)), requestB);
  assert.notEqual(openedA.trade_id, openedB.trade_id);
  const opened = await snapshot(ctx, [a, b]);
  for (const [actor, result, request] of [[a, openedA, requestA], [b, openedB, requestB]]) {
    const state = opened[actor.id], prior = before[actor.id];
    assert.equal(state.trades.length, prior.trades.length + 1, 'Per-owner trade counter');
    assert.equal(state.intents.length, prior.intents.length + 1, 'Per-owner intent counter');
    assert.equal(state.executions.length, prior.executions.length + 1, 'Per-owner audit counter');
    assert.ok(state.trades.some(t => t.id === result.trade_id && t.user_id === actor.id && t.is_paper_trade === true));
    const intent = state.intents.find(i => i.idempotency_key === request.operation_id);
    assert.equal(intent?.user_id, actor.id); assert.equal(intent?.status, 'confirmed');
    assert.equal(intent?.exchange_response?.trade_id, result.trade_id);
  }
  const own = await a.rest(`/rest/v1/trades?id=eq.${openedA.trade_id}&select=id,user_id`);
  assert.equal(own.status, 200); assert.equal(own.body.length, 1, 'RLS positive read control');
  assert.equal(own.body[0].user_id, a.id);
  const hidden = await b.rest(`/rest/v1/trades?id=eq.${openedA.trade_id}&select=id,user_id`);
  assert.equal(hidden.status, 200); same(hidden.body, [], 'B must not read A via RLS');
  const list = await b.call(`/api/paper/trades?user_id=${a.id}&id=${openedA.trade_id}&limit=100`);
  assert.equal(list.status, 200); privateResponse(list);
  assert.ok(Array.isArray(list.body?.trades), 'Expected history rows');
  const ownedIds = new Set(opened[b.id].trades.filter(t => t.is_paper_trade).map(t => t.id));
  assert.equal(list.body.stats?.total, ownedIds.size, 'Per-owner history total');
  assert.ok(list.body.trades.some(t => t.id === openedB.trade_id), 'Nonempty B positive read control');
  assert.ok(list.body.trades.every(t => ownedIds.has(t.id)), 'API history contains a foreign row');
  const closed = await b.call(`/api/paper/trades/${openedA.trade_id}/close`, post({ user_id: a.id, role: 'super_admin' }));
  assert.equal(closed.status, 503); assert.equal(closed.body?.code, 'RECONCILIATION_REQUIRED');
  privateResponse(closed); noResource(closed, openedA.trade_id);
  const replay = await b.call('/api/paper/trades', post(requestA));
  assert.ok([409, 503].includes(replay.status), 'Foreign UUID must fail closed, never replay or execute');
  noResource(replay, openedA.trade_id); privateResponse(replay);
  const patched = await b.rest(`/rest/v1/trades?id=eq.${openedA.trade_id}`, {
    method: 'PATCH', headers: { Prefer: 'return=representation' }, body: { status: 'closed', user_id: b.id },
  });
  assert.ok(patched.status === 403 || (patched.status === 200 && Array.isArray(patched.body) && patched.body.length === 0), 'RLS foreign mutation');
  const ownReplay = await a.call('/api/paper/trades', post(requestA));
  assert.equal(ownReplay.status, 200); assert.equal(ownReplay.body?.replayed, true);
  const { replayed: _replayed, ...original } = ownReplay.body;
  const { replayed: _initialReplay, ...initial } = openedA;
  same(original, initial, 'A original receipt must be stable after B collision');
  const after = await snapshot(ctx, [a, b]);
  same(after, opened, 'Cross-account requests must not alter trades, intents, receipts, quota or successful audits');
  record(ctx, 'SEC-P1_UUID_AB', { before: counts(before), after: counts(after) });
  return { requestA, openedA, openedB };
}

export async function forgedBodyCase(ctx) {
  const [a, b, free] = context(ctx, ['A', 'B', 'Free']);
  ready(Array.isArray(ctx.fixtures?.reads), 'market transport read counters');
  ready(ctx.security.backtestBody && typeof ctx.security.backtestBody === 'object', 'T1/T4 complete backtest fixture');
  const before = await snapshot(ctx, [a, b, free], true);
  const forged = { user_id: b.id, plan: 'ultra', role: 'super_admin', operation_mode: 'real', limits: { backtesting: true, daily_trades: 999999 } };
  for (const [key, value] of Object.entries(forged)) {
    const response = await a.call('/api/paper/trades', post({ ...openBody(), [key]: value }));
    assert.equal(response.status, 400, `Paper strict field ${key}`);
  }
  const reads = ctx.fixtures.reads.length;
  const refused = await free.call('/api/backtest/run', post({ ...ctx.security.backtestBody, ...forged, user_id: a.id }));
  assert.equal(refused.status, 403); assert.equal(refused.body?.code, 'PLAN_REQUIRED');
  privateResponse(refused);
  assert.equal(ctx.fixtures.reads.length, reads, 'Free forbidden before historical transport');
  const allowed = await a.call('/api/backtest/run', post({ ...ctx.security.backtestBody, ...forged, plan: 'free', user_id: free.id }));
  assertBacktest(allowed, ctx.security.backtestBody);
  const after = await snapshot(ctx, [a, b, free]);
  same(after, before, 'Forged authority fields and backtest must not mutate paper state');
  record(ctx, 'SEC-P2_FORGED_BODY', { ignoredBacktestFields: Object.keys(forged), before: counts(before), after: counts(after), freeHistoryReads: 0 });
}

export async function realCloseCase(ctx) {
  const [a, b] = context(ctx);
  const beforeFixture = await snapshot(ctx, [a, b], true);
  const id = randomUUID();
  // Local row only: no exchange connection, order or external identifier.
  await ctx.backend.admin.query(`/* T2_REAL_FIXTURE */ INSERT INTO public.trades
    (id,user_id,exchange,pair,side,strategy,is_paper_trade,entry_price,quantity,quote_amount,stop_loss,take_profit,status)
    VALUES($1,$2,'synthetic-local','BTC/USDT','buy','manual',false,100,1,100,98,105,'open')`, [id, a.id]);
  try {
    const before = await snapshot(ctx, [a, b]);
    assert.ok(before[a.id].trades.some(t => t.id === id && t.is_paper_trade === false && t.status === 'open'), 'Real-mode local row required');
    for (const actor of [a, b]) {
      const response = await actor.call(`/api/paper/trades/${id}/close`, post({ user_id: a.id, is_paper: true, operation_mode: 'paper' }));
      assert.equal(response.status, 503); assert.equal(response.body?.code, 'RECONCILIATION_REQUIRED');
      privateResponse(response); noResource(response, id);
    }
    const after = await snapshot(ctx, [a, b]);
    same(after, before, 'Real-mode row must not close or mutate any owner counters');
    // Product NIYAMA still applies to direct route calls, even for Pro.
    const niyama = await a.call('/api/trade/execute', post({ user_id: a.id, pair: 'BTC/USDT', operation_mode: 'real' }));
    assert.equal(niyama.status, 403, 'NIYAMA real execution remains inaccessible');
    same(await snapshot(ctx, [a, b]), before, 'NIYAMA refusal must not mutate SQL');
  } finally {
    await ctx.backend.admin.query('/* T2_REAL_CLEANUP */ DELETE FROM public.trades WHERE id=$1 AND user_id=$2', [id, a.id]);
  }
  const restored = await snapshot(ctx, [a, b]);
  same(restored, beforeFixture, 'Synthetic real-row cleanup must restore baseline');
  record(ctx, 'SEC-P3_REAL_CLOSE', { before: counts(beforeFixture), after: counts(restored), niyama: 403 });
}

export async function adminCase(ctx) {
  const actors = context(ctx, ['A', 'B', 'Free']);
  ready(actors.every(actor => typeof actor.rest === 'function'), 'actor-bound local PostgREST');
  const before = await snapshot(ctx, actors, true);
  const system = await ctx.backend.admin.query('/* T2_SYSTEM */ SELECT to_jsonb(s) AS state FROM public.system_settings s WHERE id=1');
  ready(system.rows.length === 1, 'existing kill-switch fixture');
  for (const actor of actors) {
    assert.equal((await actor.call(`/api/admin/users?role=super_admin&user_id=${actor.id}`)).status, 403);
    assert.equal((await actor.call('/api/admin/kill-switch', post({ halted: true, role: 'super_admin', user_id: actor.id, plan: 'ultra' }))).status, 403);
    const changed = await actor.rest(`/rest/v1/profiles?id=eq.${actor.id}`, {
      method: 'PATCH', headers: { Prefer: 'return=representation' }, body: { role: 'super_admin', plan: 'ultra', daily_trades_used: 0 },
    });
    assert.equal(changed.status, 403, 'Authenticated browser may not grant role/plan/quota');
    const rpc = await actor.rest('/rest/v1/rpc/midas_execute_paper_trade', { body: {
      p_user_id: actors[0].id, p_operation_id: randomUUID(), p_decision: {},
      p_quote_amount: 100, p_daily_limit: 5, p_max_positions: 3,
    } });
    assert.equal(rpc.status, 403, 'Paper service-only RPC must be forbidden before SQL business validation');
  }
  same((await ctx.backend.admin.query('/* T2_SYSTEM */ SELECT to_jsonb(s) AS state FROM public.system_settings s WHERE id=1')).rows, system.rows, 'Admin denial must preserve kill-switch');
  const after = await snapshot(ctx, actors);
  same(after, before, 'Ordinary profiles must retain their server authority');
  record(ctx, 'SEC-A1_ADMIN_RLS', { before: counts(before), after: counts(after) });
}

function assertBacktest(response, body) {
  assert.equal(response.status, 200, 'Pro backtest needs an actual complete positive response');
  privateResponse(response);
  assert.equal(response.body?.coverage?.complete, true);
  assert.equal(response.body?.currency, 'USDT'); assert.equal(response.body?.pnl_basis, 'net');
  const config = response.body?.result?.config;
  assert.equal(config?.initial_capital, body.capital ?? 10000);
  assert.equal(config?.symbol, body.pair); assert.equal(config?.strategy, body.strategy);
  assert.equal(config?.start_date, body.startDate); assert.equal(config?.end_date, body.endDate);
  assert.equal(config?.timeframe, body.timeframe ?? '4h'); assert.equal(config?.leverage, 1);
  assert.ok(response.body?.result?.summary && Array.isArray(response.body?.result?.trades), 'Complete backtest result');
  assert.equal(response.body?.result?.equity_curve?.[0]?.value, body.capital ?? 10000, 'Equity belongs to the same request as its config');
}

export async function interleavedBacktestCase(ctx) {
  const [a, b] = context(ctx);
  ready(ctx.security.backtestBody && typeof ctx.barrier?.arm === 'function', 'existing backtest fixture and response barrier');
  const before = await snapshot(ctx, [a, b], true);
  const requestA = { ...ctx.security.backtestBody, capital: 10000 }, requestB = { ...ctx.security.backtestBody, capital: 20000 };
  const held = ctx.barrier.arm('POST', '/api/backtest/run');
  // Attach rejection immediately; failure in B/held must still release A.
  const pending = Promise.resolve().then(() => a.call('/api/backtest/run', post(requestA))).then(value => ({ value }), error => ({ error }));
  try {
    const captured = await held.held;
    assert.equal(captured.status, 200);
    assert.equal(captured.body?.result?.config?.initial_capital, requestA.capital);
    const resultB = await b.call('/api/backtest/run', post(requestB));
    assertBacktest(resultB, requestB);
    held.release();
    const delivered = await pending;
    if (delivered.error) throw delivered.error;
    assertBacktest(delivered.value, requestA);
    const after = await snapshot(ctx, [a, b]);
    same(after, before, 'Interleaved Pro backtests may not mutate paper trades, receipts or quotas');
    record(ctx, 'SEC-B2_INTERLEAVED_PRO', { delivery: 'A held; B delivered; A released', before: counts(before), after: counts(after) });
  } finally {
    held.release();
    await pending;
  }
}

export async function profileUnavailableCase(ctx) {
  const [a, b] = context(ctx);
  ready(typeof ctx.security.withProfileUnavailable === 'function' && ctx.security.backtestBody && Array.isArray(ctx.fixtures?.reads), 'scoped real profile-storage fault with finally restoration');
  const before = await snapshot(ctx, [a, b], true);
  const reads = ctx.fixtures.reads.length;
  let calls = 0;
  await ctx.security.withProfileUnavailable(a.id, async () => {
    calls++;
    const response = await a.call('/api/backtest/run', post(ctx.security.backtestBody));
    assert.equal(response.status, 503); assert.equal(response.body?.code, 'PROFILE_UNAVAILABLE');
    assert.equal(response.body?.result, undefined, 'Storage error must not masquerade as empty results');
    privateResponse(response);
    assert.equal(ctx.fixtures.reads.length, reads, 'Unavailable profile before historical transport');
  });
  assert.equal(calls, 1, 'Fault adapter must execute exactly one real request');
  same(await snapshot(ctx, [a, b]), before, 'Profile fault must be restored');
  assertBacktest(await a.call('/api/backtest/run', post(ctx.security.backtestBody)), ctx.security.backtestBody);
  same(await snapshot(ctx, [a, b]), before, 'Recovery backtest cannot mutate paper state');
  record(ctx, 'SEC-B1_PROFILE_STORAGE', { recovery: 'real HTTP 200 after scoped 503', before: counts(before), after: counts(before) });
}

/** Read ONLY .next/static of an already built candidate. T1 provides its exact
 * SHA and a fresh marker known to be injected as the synthetic service fixture.
 * Never accepts an env path, actual credential or arbitrary file list.
 */
export async function clientServiceMarkerCase(ctx) {
  const build = ctx.security?.clientBuild;
  ready(ctx.row && build?.released === true && /^[0-9a-f]{40}$/.test(build?.sha ?? '') && build.sha === build.expectedSha, 'released existing final build SHA');
  ready(/^midas-synthetic-service-[0-9a-f]{32}$/.test(build.marker ?? '') && build.markerInjected === true, 'known synthetic service marker injection');
  ready(path.isAbsolute(build.staticDirectory ?? '') && path.basename(build.staticDirectory) === 'static' && path.basename(path.dirname(build.staticDirectory)) === '.next', 'existing .next/static directory');
  ready((await lstat(build.staticDirectory).catch(() => null))?.isDirectory() && (await lstat(path.dirname(build.staticDirectory)).catch(() => null))?.isDirectory(), 'existing client artifact root without symlink');
  const root = await realpath(build.staticDirectory), marker = build.marker;
  const forms = [marker, Buffer.from(marker).toString('base64'), Buffer.from(marker).toString('base64url')];
  let files = 0;
  async function scan(directory) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      ready(!entry.isSymbolicLink(), 'client artifact without symlink');
      const target = path.join(directory, entry.name);
      if (entry.isDirectory()) await scan(target);
      else if (/\.(?:js|mjs|map)$/.test(entry.name)) {
        const content = await readFile(target, 'utf8'); files++;
        assert.ok(forms.every(form => !content.includes(form)), 'Synthetic service marker leaked into a client artifact');
        assert.ok(!/SUPABASE_SERVICE_ROLE_KEY|createServiceClient/.test(content), 'Server privilege reference in client artifact');
      }
    }
  }
  await scan(root);
  ready(files > 0, 'nonempty existing client chunks');
  record(ctx, 'SEC-C1_CLIENT_SERVICE', { sha: build.sha, files, markerAbsent: true });
}

export async function securityCases(ctx) {
  // SEC-P4 rollback stays in T3's assigned fixture; no duplicate SQL trigger here.
  for (const run of [crossAccountUuidCase, forgedBodyCase, realCloseCase, adminCase,
    interleavedBacktestCase, profileUnavailableCase, clientServiceMarkerCase]) await run(ctx);
}
