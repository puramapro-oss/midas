import test from 'node:test';
import assert from 'node:assert/strict';
// Test-only JavaScript source harness.
import { sourceLoader, TestResponse } from '../../../audits/midas-t4-20261012/source-loader.mjs';
const request = { pair: 'BTC/USDT', strategy: 'momentum', timeframe: '1h', capital: 10000,
  startDate: '2026-01-01T00:00:00Z', endDate: '2026-01-03T04:00:00Z', stopLossPct: 5, takeProfitPct: 20 };
function setup(mode = 'ok') {
  const first = Date.parse(request.startDate), endExclusive = Date.parse(request.endDate);
  const candles = Array.from({ length: 52 }, (_, i) => ({ timestamp: first + i * 3600000, open: 100, high: i === 51 ? 111 : 101, low: 99, close: i === 51 ? 110 : 100, volume: 1 }));
  const query = { select() { return this; }, eq() { return this; }, single: async () => ({ data: { plan: mode === 'free' ? 'free' : 'pro' }, error: mode === 'profile-error' ? {} : null }) };
  const db = { auth: { getUser: async () => ({ data: { user: mode === 'anonymous' ? null : { id: 'owner' } }, error: null }) }, from: () => query };
  class Strategy { analyze() { return { action: 'buy', confidence: 0.8, entry_price: 100, stop_loss: 95, take_profit: 120 }; } }
  const mocks: Record<string, unknown> = { 'next/server': { NextResponse: TestResponse }, 'next/headers': { cookies: async () => ({ getAll: () => [] }) },
    '@/lib/supabase/request-client': { createReadOnlyServerClient: () => db }, '@/lib/utils/constants': { PLAN_LIMITS: { pro: { limits: { backtesting: true } } } },
    '@/lib/utils/rate-limiter': { checkRateLimit: async () => ({ allowed: mode !== 'rate' }) },
    '@/lib/exchange/kraken-public': { fetchHistoricalKlines: async () => {
      if (mode === 'provider-error') throw new Error('PRIVATE_PROVIDER_ERROR');
      return { candles: mode === 'short' ? candles.slice(1) : mode === 'gap' ? candles.map((c, i) => ({ ...c, timestamp: c.timestamp + (i === 20 ? 1 : 0) })) : candles,
        first, endExclusive, complete: mode !== 'incomplete', sources: ['synthetic'] };
    } },
  };
  // The delivered T5 provider is exercised with only its HTTP boundary mocked.
  if (mode === 'delivered-provider') delete mocks['@/lib/exchange/kraken-public'];
  for (const [path, name] of [['momentum', 'MomentumStrategy'], ['mean-reversion', 'MeanReversionStrategy'], ['grid', 'GridStrategy'], ['scalping', 'ScalpingStrategy'], ['swing', 'SwingStrategy'], ['dca', 'DCAStrategy'], ['smart-entry', 'SmartEntryStrategy']]) mocks['@/lib/trading/strategies/' + path] = { [name]: Strategy };
  return sourceLoader(mocks);
}
async function response(mode = 'ok', body = request) {
  return setup(mode)('src/app/api/backtest/run/route.ts').POST(new Request('https://local.test/', { method: 'POST', body: JSON.stringify(body) }));
}
test('actual backtest API runs the engine and returns complete net equity with simulated fees', async () => {
  const res = await response(); assert.equal(res.status, 200); const body = await res.json();
  assert.equal(body.currency, 'USDT'); assert.equal(body.pnl_basis, 'net'); assert.equal(body.coverage.candles, 52);
  assert.equal(body.result.equity_curve.length, 53); assert(body.result.summary.total_fees > 0);
  assert(Math.abs(body.result.equity_curve.at(-1).value - 10000 - body.result.summary.total_pnl) < 1e-8);
});
test('delivered T5 history, route, engine and client reconcile; failed provider page gives no result', async t => {
  let partial = false;
  const urls: URL[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string | URL | Request) => {
    const u = new URL(String(url)); urls.push(u);
    const first = Number(u.searchParams.get('since')) * 1000, count = 52;
    const rows = Array.from({ length: count - (partial ? 1 : 0) }, (_, i) => {
      const time = first + i * 3600000;
      return [time / 1000, '100', i === 51 ? '111' : '101', '99', i === 51 ? '110' : '100', '100', '1', 1];
    });
    return Response.json({ error: [], result: { XXBTZUSDT: rows, last: String((first + rows.length * 3600000) / 1000) } });
  });
  const reply = await response('delivered-provider');
  assert.equal(reply.status, 200);
  const body = await reply.json();
  assert.equal(body.market_data_source, 'kraken');
  assert.equal(body.coverage.candles, 52);
  assert.equal(urls.length, 1);
  assert.equal(urls[0].origin + urls[0].pathname, 'https://api.kraken.com/0/public/OHLC');
  assert.equal(urls[0].searchParams.get('since'), String(Date.parse(request.startDate) / 1000));
  assert(Math.abs(body.result.equity_curve.at(-1).value - request.capital - body.result.summary.total_pnl) < 1e-8);
  partial = true;
  const bad = await response('delivered-provider');
  assert.equal(bad.status, 503);
  assert.equal((await bad.json()).result, undefined);
  t.mock.method(globalThis, 'fetch', async () => TestResponse.json(body));
  const { requestBacktest } = setup()('src/lib/trading/backtest-client.ts');
  assert.equal((await requestBacktest(request)).result.summary.total_pnl, body.result.summary.total_pnl);
});
test('actual backtest API discards incomplete/gapped/failed data and retains access errors', async () => {
  for (const mode of ['short', 'gap', 'incomplete', 'provider-error', 'profile-error']) {
    const res = await response(mode); assert.equal(res.status, 503, mode); const body = await res.json();
    assert.equal(body.result, undefined); assert(!JSON.stringify(body).includes('PRIVATE_'));
  }
  for (const [mode, status] of [['anonymous', 401], ['free', 403], ['rate', 429]] as const) assert.equal((await response(mode)).status, status);
  for (const changes of [{ startDate: '2026-02-30' }, { startDate: '2026-01-01T00:00:00' }, { pair: 'BTC/EUR' }, { capital: -1 }]) assert.equal((await response('ok', { ...request, ...changes })).status, 400);
});
test('backtest client accepts unchanged net totals and refuses stale/partial/corrupted replies', async t => {
  const valid = await (await response()).json(); let candidate = valid;
  t.mock.method(globalThis, 'fetch', async () => TestResponse.json(candidate));
  const { requestBacktest } = setup()('src/lib/trading/backtest-client.ts');
  const accepted = await requestBacktest(request); assert.equal(accepted.result.summary.total_pnl, valid.result.summary.total_pnl);
  const mutations = [
    (b: typeof valid) => { b.coverage.complete = false; },
    (b: typeof valid) => { b.result.config.symbol = 'ETH/USDT'; },
    (b: typeof valid) => { b.result.summary.total_pnl -= b.result.summary.total_fees; },
    (b: typeof valid) => { b.result.equity_curve.pop(); },
    (b: typeof valid) => { b.result.summary.sharpe_ratio = 'Infinity'; },
    (b: typeof valid) => { b.result.summary.avg_loss = null; },
    (b: typeof valid) => { b.result.monthly_returns[0].pnl = null; },
  ];
  for (const change of mutations) { candidate = structuredClone(valid); change(candidate); await assert.rejects(requestBacktest(request)); }
});
