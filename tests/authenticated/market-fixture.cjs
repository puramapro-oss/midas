// Authorized synthetic raw observations, never a provider/live proof.
// Constant OHLC offers an independent no-trade/zero-return backtest oracle.
const intervals = { '1m': 60000, '4h': 14400000 };
function marketFixture(url, now = Date.now(), mode = 'available') {
  if (url.origin !== 'https://api.binance.com' || !['/api/v3/aggTrades', '/api/v3/klines'].includes(url.pathname)) return null;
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
module.exports = { marketFixture };
