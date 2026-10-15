// Authorized synthetic raw observations, never a provider/live proof.
// Constant OHLC offers an independent no-trade/zero-return backtest oracle.
const intervals = { '1m': 60000, '4h': 14400000 };
const krakenIntervals = new Set([1, 5, 15, 60, 240, 1440]);
function marketFixtureProvenance(url) {
  if (url.username || url.password || url.hash) return null;
  const provider = url.origin === 'https://api.binance.com' && ['/api/v3/aggTrades', '/api/v3/klines'].includes(url.pathname)
    ? 'binance' : url.origin === 'https://api.kraken.com' && ['/0/public/OHLC', '/0/public/Trades'].includes(url.pathname) ? 'kraken' : null;
  return provider ? { kind: 'synthetic-raw-market', provider, endpoint: url.pathname, live: false } : null;
}
// Only these local seams can reach the raw fixture. Unknown/private requests
// stay denied instead of falling through to the application or native fetch.
function marketFixtureURL(requestPath) {
  const prefix = requestPath.startsWith('/market-fixture/kraken/') ? '/market-fixture/kraken' : '/market-fixture';
  if (!requestPath.startsWith(prefix + '/')) return null;
  const origin = prefix.endsWith('/kraken') ? 'https://api.kraken.com' : 'https://api.binance.com';
  const suffix = requestPath.slice(prefix.length);
  if (suffix.startsWith('//')) return null;
  const url = new URL(suffix, origin);
  return url.origin === origin && marketFixtureProvenance(url) ? url : null;
}
function krakenFixture(url, now, mode) {
  const entries = [...url.searchParams];
  const keys = url.pathname === '/0/public/Trades' ? ['pair', 'count'] : ['pair', 'interval', 'since'];
  if (entries.length !== keys.length || !keys.every(key => url.searchParams.getAll(key).length === 1)) {
    return { status: 400, body: { error: ['INVALID_FIXTURE_QUERY'] } };
  }
  const pair = url.searchParams.get('pair');
  if (!['XBTUSDT', 'ETHUSDT'].includes(pair)) return { status: 400, body: { error: ['FIXTURE_PAIR_NOT_AUTHORIZED'] } };
  if (mode === 'positive') return { status: 400, body: { error: ['PINNED_FIXTURE_UNSUPPORTED_PROVIDER'] } };
  if (url.pathname === '/0/public/Trades') {
    if (url.searchParams.get('count') !== '1') return { status: 400, body: { error: ['INVALID_FIXTURE_QUERY'] } };
    const observed = now - (mode === 'stale' ? 300000 : 0);
    return { status: 200, body: { error: [], result: {
      [pair]: [[mode === 'malformed_quote' ? 'not-a-price' : '100', '1', observed / 1000, 'b', 'm', '', 1]],
      last: String(BigInt(observed) * 1000000n),
    } } };
  }
  const interval = Number(url.searchParams.get('interval'));
  const step = interval * 60000;
  const since = Number(url.searchParams.get('since')) * 1000;
  const end = Math.floor(now / step) * step;
  if (!krakenIntervals.has(interval) || !Number.isSafeInteger(since) || since <= 0 || since % step || since > end) {
    return { status: 400, body: { error: ['INVALID_FIXTURE_WINDOW'] } };
  }
  // Model the bounded rolling response, including the current unclosed row.
  // Never invent old history just because a caller supplied an old `since`.
  const start = Math.max(since, end - 719 * step);
  const rows = Array.from({ length: (end - start) / step + 1 }, (_, i) => [
    (start + i * step - (mode === 'stale' ? 720 * step : 0)) / 1000,
    '100', '100', '100', '100', '100', '1000', 1,
  ]);
  return { status: 200, body: { error: [], result: {
    [pair]: mode === 'incomplete' ? rows.slice(Math.ceil(rows.length / 2)) : rows,
    last: (end - step) / 1000,
  } } };
}
function marketFixture(url, now = Date.now(), mode = 'available') {
  const provenance = marketFixtureProvenance(url);
  if (!provenance) return null;
  if (provenance.provider === 'kraken') {
    const result = mode === 'outage' ? { status: 503, body: { error: ['SYNTHETIC_OUTAGE'] } } : krakenFixture(url, now, mode);
    return { ...result, provenance };
  }
  if (mode === 'outage') return { status: 503, body: { code: 'SYNTHETIC_OUTAGE' } };
  const symbol = url.searchParams.get('symbol');
  if (!['BTCUSDT', 'ETHUSDT'].includes(symbol)) return { status: 400, body: { code: 'FIXTURE_PAIR_NOT_AUTHORIZED' } };
  if (url.pathname.endsWith('/aggTrades')) return { status: 200, body: [{ a: 1, p: mode === 'malformed_quote' ? 'not-a-price' : '100', q: '1', T: now - (mode === 'stale' ? 300000 : 0), m: false }] };
  const step = intervals[url.searchParams.get('interval')];
  const limit = Number(url.searchParams.get('limit'));
  const end = Number(url.searchParams.get('endTime')) + 1;
  const start = url.searchParams.has('startTime') ? Number(url.searchParams.get('startTime')) : end - limit * step;
  if (!step || !Number.isInteger(limit) || limit < 1 || limit > 1000 || !Number.isSafeInteger(start) || start <= 0 || start % step || end > now || end - start !== step * limit) return { status: 400, body: { code: 'INVALID_FIXTURE_WINDOW' } };
  const rows = Array.from({ length: limit }, (_, index) => [start + index * step, '100', '100', '100', '100', '1000', start + (index + 1) * step - 1]);
  // Remove half the window: the paper shield intentionally tolerates small
  // gaps (58-minute coverage), unlike the exact backtest pagination contract.
  return { status: 200, body: mode === 'incomplete' ? rows.slice(Math.ceil(rows.length / 2)) : rows };
}
module.exports = { marketFixture, marketFixtureProvenance, marketFixtureURL };
