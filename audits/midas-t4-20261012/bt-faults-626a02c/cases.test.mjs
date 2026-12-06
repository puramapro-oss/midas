import test from 'node:test';
import assert from 'node:assert/strict';
import { sourceLoader, TestResponse } from '../source-loader.mjs';
import fixture from '../positive-backtest-c6d1764/fixture.json' with { type: 'json' };
import validReply from '../positive-backtest-c6d1764/actual-backtest.json' with { type: 'json' };
import { backtestFaultResponse, faultModes, runBT03UpstreamRecovery, runBT04LateParameters } from './cases.mjs';

const request = fixture.request;
const apiPath = 'src/app/api/backtest/run/route.ts';
const clientPath = 'src/lib/trading/backtest-client.ts';
const url = 'https://api.binance.com/api/v3/klines?' + new URLSearchParams({ symbol: 'BTCUSDT', interval: '4h', limit: '180',
  startTime: String(Date.parse(request.startDate)), endTime: String(Date.parse(request.endDate) - 1) });
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
function setup({ provider, rate } = {}) {
  const query = { select() { return this; }, eq() { return this; }, single: async () => ({ data: { plan: 'pro' }, error: null }) };
  const db = { auth: { getUser: async () => ({ data: { user: { id: 'synthetic-owner' } }, error: null }) }, from: () => query };
  return sourceLoader({ 'next/server': { NextResponse: TestResponse }, 'next/headers': { cookies: async () => ({ getAll: () => [] }) },
    '@/lib/supabase/request-client': { createReadOnlyServerClient: () => db }, '@/lib/utils/constants': { PLAN_LIMITS: { pro: { limits: { backtesting: true } } } },
    '@/lib/utils/rate-limiter': { checkRateLimit: async () => rate ?? { allowed: true } },
    ...(provider ? { '@/lib/exchange/binance-public': { fetchHistoricalKlines: provider } } : {}),
  });
}
const post = (load, signal) => load(apiPath).POST(new Request('https://local.test/api/backtest/run', {
  method: 'POST', body: JSON.stringify(request), signal,
}));

test('missing integration capabilities are PRECONDITION_NOT_READY before side effects', async () => {
  for (const run of [runBT03UpstreamRecovery, runBT04LateParameters]) {
    await assert.rejects(run({}), e => e.code === 'PRECONDITION_NOT_READY');
  }
  await assert.rejects(runBT03UpstreamRecovery({ page: {}, row: {}, call() {}, backend: { admin: { query() { throw Error('must not reach SQL'); } } }, fixtures: {} }),
    /PRECONDITION_NOT_READY.*btFaults/);
  await assert.rejects(runBT04LateParameters({ page: {}, row: {}, call() {}, backend: { admin: { query() { throw Error('must not reach SQL'); } } } }),
    /PRECONDITION_NOT_READY.*fixture state/);
});

test('raw fault fixture is exact-window GET only, preserves malformed bytes and Retry-After', async () => {
  assert.equal(await backtestFaultResponse('https://outside.invalid/', {}, '500'), null);
  await assert.rejects(backtestFaultResponse(url, { method: 'POST' }, '500'));
  await assert.rejects(backtestFaultResponse(url.replace('BTCUSDT', 'BTCUSD'), {}, '500'));
  assert.equal(await (await backtestFaultResponse(url, {}, 'malformed')).text(), '{unfinished');
  const throttled = await backtestFaultResponse(url, {}, '429'); assert.equal(throttled.headers.get('retry-after'), '1');
  assert.equal((await (await backtestFaultResponse(url, {}, 'incomplete')).json()).length, 179);
  assert.equal((await (await backtestFaultResponse(url, {}, 'stale')).json())[0][0], Date.parse(request.startDate) - 14400000);
  const controller = new AbortController();
  const timeout = backtestFaultResponse(url, { signal: controller.signal }, 'timeout');
  controller.abort(); await assert.rejects(timeout, { name: 'AbortError' });
});

// Real T5 transport, parser, historical reader, route, DCA and engine. Only raw
// fetch/Auth/rate boundaries are synthetic. Each test owns a new reader scope.
for (const mode of faultModes.filter(m => !['429', 'timeout'].includes(m))) {
  test(`BT03 real upstream ${mode} refuses totals then recovers without cached failure`, async t => {
    let current = mode; let reads = 0;
    t.mock.method(globalThis, 'fetch', async (input, init) => { reads++; return backtestFaultResponse(input, init, current); });
    const load = setup();
    const failed = await post(load); assert.equal(failed.status, 503);
    assert.equal((await failed.json()).result, undefined); assert.ok(reads > 0 && reads <= 2);
    current = 'positive';
    const recovered = await post(load); assert.equal(recovered.status, 200);
    const body = await recovered.json();
    assert.equal(body.currency, 'USDT'); assert.equal(body.market_data_source, 'binance');
    assert.equal(body.coverage.complete, true); assert.equal(body.coverage.first_open_time, Date.parse(request.startDate));
    assert.equal(body.coverage.end_exclusive, Date.parse(request.endDate));
  });
}

test('RED-BT03-01 upstream Retry-After survives route and cooldown recovery', async t => {
  let current = '429'; let reads = 0;
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-13T00:00:00Z') });
  t.mock.method(globalThis, 'fetch', async (input, init) => { reads++; return backtestFaultResponse(input, init, current); });
  const load = setup();
  const failed = await post(load); const body = await failed.json();
  assert.equal(failed.status, 503); assert.equal(body.code, 'HISTORY_RATE_LIMITED');
  assert.equal(body.retry_after_ms, 1000); assert.equal(failed.headers.get('retry-after'), '1');
  current = 'positive';
  assert.equal((await post(load)).status, 503); assert.equal(reads, 1, 'No GET during reader cooldown');
  t.mock.timers.tick(1001);
  assert.equal((await post(load)).status, 200); assert.equal(reads, 2);
});

test('RED-BT03-02 real reader timeout remains distinct and a subsequent request recovers', async t => {
  const reached = deferred(); let current = 'timeout';
  t.mock.timers.enable({ apis: ['setTimeout'] });
  t.mock.method(globalThis, 'fetch', async (input, init) => { reached.resolve(); return backtestFaultResponse(input, init, current); });
  const load = setup(); const pending = post(load); await reached.promise;
  t.mock.timers.tick(4001);
  const failed = await pending; assert.equal(failed.status, 503);
  assert.equal((await failed.json()).code, 'HISTORY_TIMEOUT');
  current = 'positive'; assert.equal((await post(load)).status, 200);
});

test('RED-BT03-03 route propagates cancellation and never runs a result after abort', async () => {
  const controller = new AbortController(); let receivedSignal;
  const load = setup({ provider: async (...args) => {
    receivedSignal = args[4]?.signal; controller.abort();
    return { candles: fixture.candles, first: Date.parse(request.startDate), endExclusive: Date.parse(request.endDate), complete: true, sources: ['binance'] };
  } });
  const response = await post(load, controller.signal);
  assert.equal(response.status, 503); assert.equal((await response.json()).code, 'BACKTEST_CANCELLED');
  assert.ok(receivedSignal?.aborted);
});

test('RED-BT03-04 local 429 exposes bounded delay from the existing limiter reset', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-13T00:00:00Z') });
  const response = await post(setup({ rate: { allowed: false, reset: Date.now() + 1250 } }));
  assert.equal(response.status, 429); assert.equal(response.headers.get('retry-after'), '2');
  assert.equal((await response.json()).retry_after_ms, 1250);
});

test('RED-BT03-05 client retains HTTP code/status and bounded Retry-After without automatic POST retry', async t => {
  let reads = 0;
  t.mock.method(globalThis, 'fetch', async () => { reads++; return Response.json({ code: 'HISTORY_RATE_LIMITED', error: 'Historique indisponible' }, { status: 503, headers: { 'Retry-After': '2' } }); });
  const client = setup()(clientPath);
  await assert.rejects(client.requestBacktest(request), e => e.code === 'HISTORY_RATE_LIMITED' && e.status === 503 && e.retryAfterMs === 2000);
  assert.equal(reads, 1);
});

test('RED-BT04-01 aborted A settles before late JSON; B parameters remain independent', async t => {
  const aJson = deferred(); const captured = deferred(); let calls = 0;
  const bRequest = { ...request, takeProfitPct: 6 };
  const bReply = structuredClone(validReply); bReply.result.config.take_profit_pct = 6;
  t.mock.method(globalThis, 'fetch', async () => {
    if (++calls === 1) return { ok: true, status: 200, headers: new Headers(), json: () => { captured.resolve(); return aJson.promise; } };
    return Response.json(bReply);
  });
  const { requestBacktest } = setup()(clientPath);
  const controller = new AbortController(); let outcome = 'PENDING';
  const a = requestBacktest(request, controller.signal).then(() => { outcome = 'ACCEPTED'; }, e => { outcome = e.name; });
  await captured.promise; controller.abort();
  await new Promise(resolve => setImmediate(resolve));
  const beforeDelivery = outcome;
  const b = await requestBacktest(bRequest);
  aJson.resolve(validReply); await a;
  assert.equal(beforeDelivery, 'AbortError', 'Must settle at abort, not after a late JSON body');
  assert.equal(outcome, 'AbortError'); assert.equal(b.result.config.take_profit_pct, 6);
});

test('RED-BT04-02 request parameters are snapshotted before the first await', async t => {
  const response = deferred();
  t.mock.method(globalThis, 'fetch', () => response.promise);
  const input = { ...request }; const pending = setup()(clientPath).requestBacktest(input);
  input.capital = 20000;
  response.resolve(Response.json(validReply));
  const actual = await pending; assert.equal(actual.result.config.initial_capital, 10000);
});

test('retry hints reject invalid/overflow delays and reuse HTTP-date semantics', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-13T00:00:00Z') });
  let payload; let header;
  t.mock.method(globalThis, 'fetch', async () => Response.json(payload, { status: 503,
    headers: header === undefined ? {} : { 'Retry-After': header } }));
  const { requestBacktest } = setup()(clientPath);
  for (const value of [-1, '2000', null, 2_147_483_648]) {
    payload = { retry_after_ms: value }; header = undefined;
    await assert.rejects(requestBacktest(request), e => e.retryAfterMs === undefined && e.status === 503);
  }
  for (const value of ['-1', 'Infinity', '1e300', '2147484', 'nonsense']) {
    payload = {}; header = value;
    await assert.rejects(requestBacktest(request), e => e.retryAfterMs === undefined);
  }
  payload = {}; header = 'Tue, 13 Oct 2026 00:00:02 GMT';
  await assert.rejects(requestBacktest(request), e => e.retryAfterMs === 2000);
  payload = { retry_after_ms: 1250 }; header = '2';
  await assert.rejects(requestBacktest(request), e => e.retryAfterMs === 1250);
});

test('already aborted requests never reach fetch/provider; network errors stay distinct', async t => {
  let reads = 0;
  t.mock.method(globalThis, 'fetch', async () => { reads++; throw Error('synthetic network failure'); });
  const controller = new AbortController(); controller.abort();
  const load = setup({ provider: () => { throw Error('provider must not be reached'); } });
  const { requestBacktest } = load(clientPath);
  await assert.rejects(requestBacktest(request, controller.signal), { name: 'AbortError' });
  assert.equal(reads, 0);
  const response = await post(load, controller.signal);
  assert.equal(response.status, 503); assert.equal((await response.json()).code, 'BACKTEST_CANCELLED');
  await assert.rejects(requestBacktest(request), e => e.code === 'BACKTEST_NETWORK_ERROR' && e.status === 0 && !e.message.includes('synthetic'));
  assert.equal(reads, 1);
});

test('timeout settles while fetch ignores abort, removes listener and discards late success', async t => {
  const pendingResponse = deferred();
  t.mock.method(globalThis, 'fetch', () => pendingResponse.promise);
  const controller = new AbortController();
  const added = t.mock.method(controller.signal, 'addEventListener');
  const removed = t.mock.method(controller.signal, 'removeEventListener');
  const reason = new DOMException('Synthetic deadline', 'TimeoutError');
  let settled = false;
  const pending = setup()(clientPath).requestBacktest(request, controller.signal).then(
    () => assert.fail('late success must not be accepted'), error => { assert.equal(error, reason); settled = true; });
  controller.abort(reason);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(settled, true); assert.equal(added.mock.callCount(), 1); assert.equal(removed.mock.callCount(), 1);
  pendingResponse.resolve(Response.json(validReply));
  await pending; await new Promise(resolve => setImmediate(resolve));
});
