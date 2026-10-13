// Audit-only server-fetch seam for T1. Does not open a socket or patch a guard.
// Unknown requests MUST continue to the existing deny policy, never native fetch.
export function historicalFixtureResponse(input, init, fixture, variant = 'positive') {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
  if (url.origin !== 'https://api.binance.com' || url.pathname !== '/api/v3/klines') return null;
  const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
  if (method !== 'GET' || url.username || url.password || url.hash) throw new Error('Unexpected synthetic history request');
  const query = Object.fromEntries(url.searchParams);
  const expected = { symbol: 'BTCUSDT', interval: '4h', limit: '180',
    startTime: String(fixture.candles[0].timestamp), endTime: String(Date.parse(fixture.request.endDate) - 1) };
  if ([...url.searchParams].length !== 5 || Object.keys(expected).some(k => query[k] !== expected[k])) {
    throw new Error('Synthetic history request does not match pinned fixture');
  }
  const rows = structuredClone(fixture.binance_klines);
  if (variant === 'missing') rows.splice(40, 1);
  else if (variant === 'duplicate') rows[40] = structuredClone(rows[39]);
  else if (variant === 'invalid-ohlc') rows[80][2] = '1';
  else if (variant === 'wrong-close-time') rows[80][6]++;
  else if (variant === 'timeout') { rows[179][2] = '106.5'; rows[179][4] = '106'; }
  else if (variant === 'transport-error') throw new Error('Synthetic offline transport error');
  else if (variant !== 'positive') throw new Error('Unknown history fixture variant');
  return Response.json(rows);
}
