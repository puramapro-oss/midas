import test, { beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
// Handler unit tests: native Response substitute, NOT a running Next server.
mock.module('next/server', { namedExports: { NextResponse: { json: Response.json } } });
const { GET: candles } = await import('./candles/route.ts');
const { GET: prices } = await import('./prices/route.ts');
const { GET: pairs } = await import('./pairs/route.ts');
let now = Date.now();
beforeEach(t => { assert.ok('mock' in t); now += 3_600_000; t.mock.method(Date, 'now', () => now); });
const request = () => new Request('https://app.invalid/api/market/candles?pair=BTC/USDT&timeframe=1m&limit=10');

test('route candles: closes, devise, provenance et no-store', async t => {
  const end = Math.floor(now / 60_000) * 60_000;
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    assert.equal(new URL(url).hostname, 'api.kraken.com');
    return Response.json({ error: [], result: { XXBTZUSDT: Array.from({ length: 10 }, (_, i) => {
      const time = end - (10 - i) * 60_000; return [time / 1000, '100', '110', '90', '105', '100', '2', 1];
    }), last: end / 1000 } });
  });
  const response = await candles(request()); assert.equal(response.status, 200); assert.equal(response.headers.get('cache-control'), 'no-store');
  const body = await response.json(); assert.equal(body.quote_currency, 'USDT'); assert.equal(body.source, 'kraken');
  assert.equal(body.timestamp_basis, 'open'); assert.equal(body.read.body, undefined);
});
test('route candles: validation et annulation sans appel', async t => {
  let calls = 0; t.mock.method(globalThis, 'fetch', async () => { calls++; throw Error('unexpected'); });
  assert.equal((await candles(new Request('https://app.invalid/api/market/candles?pair=BTCUSDT'))).status, 400);
  const control = new AbortController(); control.abort();
  assert.equal((await candles(new Request(request(), { signal: control.signal }))).status, 499); assert.equal(calls, 0);
});
for (const status of [401, 403, 429, 503]) test(`route candles: refus ${status}, pas de source de secours`, async t => {
  let calls = 0; t.mock.method(globalThis, 'fetch', async (url: string) => {
    calls++; assert.equal(new URL(url).hostname, 'api.kraken.com');
    return Response.json({}, { status, headers: status === 429 ? { 'Retry-After': '30' } : {} });
  });
  const response = await candles(request()); const body = await response.json();
  assert.equal(response.status, status === 429 ? 429 : 503); assert.equal(body.source, 'none');
  assert.equal(calls, status === 503 ? 2 : 1); if (status === 429) assert.equal(response.headers.get('retry-after'), '30');
});
test('prices: IDs explicites, USD indicatif, POL pas MATIC implicite', async t => {
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    const ids = new URL(url).searchParams.get('ids')!.split(','); assert.ok(ids.includes('polygon-ecosystem-token')); assert.ok(!ids.includes('polygon'));
    return Response.json(Object.fromEntries(ids.map(id => [id, { usd: 1, usd_24h_vol: 2, usd_24h_change: 0, last_updated_at: Math.floor(now / 1000) }])));
  });
  const response = await prices(new Request('https://app.invalid/api/market/prices'));
  assert.equal(response.status, 200); const body = await response.json(); assert.equal(body.indicative, true); assert.equal(body.currency, 'USD');
});
test('prices partiels ne deviennent jamais un succès; catalogue reste non vérifié', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({}));
  assert.equal((await prices(new Request('https://app.invalid/api/market/prices'))).status, 503);
  const body = await (await pairs()).json(); assert.equal(body.availability, 'UNVERIFIED'); assert.equal(body.executable, false);
});
