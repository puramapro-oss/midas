import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { fetchHistoricalKlines, fetchKlinesWithSource, fetchPaperQuote, fetchCoinGeckoOhlc } from './binance-public.ts';
const STEP = 60_000;
let now = Date.now();
beforeEach(t => { assert.ok("mock" in t); now += 3_600_000; t.mock.method(Date, 'now', () => now); });
const row = (time: number, step = STEP) => [time, '100', '110', '90', '105', '2', time + step - 1, '210', 1, '1', '105', '0'];

test('1001 bougies: deux pages bornées, ordre, provenance et limites exclusives', async t => {
  const end = Math.floor(now / STEP) * STEP; const start = end - 1001 * STEP; const urls: URL[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string | URL | Request) => {
    const parsed = new URL(String(url)); urls.push(parsed);
    const first = Number(parsed.searchParams.get('startTime')); const count = Number(parsed.searchParams.get('limit'));
    return Response.json(Array.from({ length: count }, (_, i) => row(first + i * STEP)));
  });
  const result = await fetchHistoricalKlines('BTC/USDT', '1m', start, end);
  assert.equal(result.complete, true); assert.equal(result.candles.length, 1001); assert.deepEqual(result.sources, ['binance']);
  assert.equal(result.candles[1000].timestamp, end - STEP); assert.equal(urls.length, 2);
  assert.equal(urls[0].searchParams.get('endTime'), String(start + 1000 * STEP - 1));
  assert.equal(urls[1].searchParams.get('startTime'), String(start + 1000 * STEP));
  assert.equal(urls[1].searchParams.get('endTime'), String(end - 1));
});

test('pagination partielle, hors bornes ou doublon rejetés; reprise explicite complète', async t => {
  const end = Math.floor(now / STEP) * STEP; const start = end - 1001 * STEP;
  let fail = true; let calls = 0;
  t.mock.method(globalThis, 'fetch', async (url: string | URL | Request) => {
    calls++; const q = new URL(String(url)).searchParams; const first = Number(q.get('startTime')); const count = Number(q.get('limit'));
    return Response.json(fail && count === 1 ? [row(first - STEP)] : Array.from({ length: count }, (_, i) => row(first + i * STEP)));
  });
  const bad = await fetchHistoricalKlines('ETH/USDT', '1m', start, end);
  assert.equal(bad.complete, false); assert.deepEqual(bad.candles, []); assert.ok('resume_from' in bad); assert.equal(bad.resume_from, start);
  fail = false; const retry = await fetchHistoricalKlines('ETH/USDT', '1m', start, end);
  assert.equal(retry.complete, true); assert.equal(calls, 4);
});

test('annulation entre pages: aucune lecture de la page suivante', async t => {
  const end = Math.floor(now / STEP) * STEP; const signal = new AbortController(); let calls = 0;
  t.mock.method(globalThis, 'fetch', async (url: string | URL | Request) => {
    calls++; const q = new URL(String(url)).searchParams; const first = Number(q.get('startTime'));
    return { status: 200, json: async () => { signal.abort(); return Array.from({ length: 1000 }, (_, i) => row(first + i * STEP)); } } as Response;
  });
  const result = await fetchHistoricalKlines('BTC/USDT', '1m', end - 1001 * STEP, end, { signal: signal.signal });
  assert.equal(result.complete, false); assert.equal(calls, 1); assert.deepEqual(result.candles, []);
});

test('bornes impossibles et symboles injectés rejetés avant réseau', async t => {
  let calls = 0; t.mock.method(globalThis, 'fetch', async () => { calls++; throw Error('unexpected'); });
  await assert.rejects(fetchHistoricalKlines('BTC/USDT', '1m', now - 6000 * STEP, now));
  await assert.rejects(fetchHistoricalKlines('BTC/USDT', '1m', now, now + STEP));
  await assert.rejects(fetchKlinesWithSource('BTCUSDT', '1m', 1));
  await assert.rejects(fetchKlinesWithSource('BTC/USDT&symbol=ETHBTC', '1m', 1));
  assert.equal(calls, 0);
});

test('dernière bougie périmée rejetée, requête ferme endTime avant la bougie courante', async t => {
  const end = Math.floor(now / STEP) * STEP;
  t.mock.method(globalThis, 'fetch', async (url: string | URL | Request) => {
    assert.equal(new URL(String(url)).searchParams.get('endTime'), String(end - 1));
    return Response.json([row(end - 2 * STEP)]);
  });
  assert.equal((await fetchKlinesWithSource('BTC/USDT', '1m', 1)).source, 'none');
});

test('cotations paper gardent heure exchange, rejettent stale et ne sont pas des fills', async t => {
  let time = now - 1500;
  t.mock.method(globalThis, 'fetch', async () => Response.json([{ p: '100', T: time }]));
  assert.deepEqual(await fetchPaperQuote('BTC/USDT'), { pair: 'BTC/USDT', price: 100, observed_at: time, source: 'binance_aggTrades' });
  time = now - 180_000; assert.equal(await fetchPaperQuote('BTC/USDT'), null);
});

test('cotations simultanées liées à leur paire explicite et au symbole demandé', async t => {
  const symbols: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string | URL | Request) => {
    const parsed = new URL(String(url));
    assert.equal(parsed.hostname, 'api.binance.com');
    assert.equal(parsed.pathname, '/api/v3/aggTrades');
    const symbol = parsed.searchParams.get('symbol')!; symbols.push(symbol);
    return Response.json([{ p: symbol === 'BTCUSDT' ? '100' : '200', T: now - 1000 }]);
  });
  const [btc, eth] = await Promise.all([fetchPaperQuote(' btc/usdt '), fetchPaperQuote('ETH/USDT')]);
  assert.deepEqual(symbols.sort(), ['BTCUSDT', 'ETHUSDT']);
  assert.deepEqual(btc, { pair: 'BTC/USDT', price: 100, observed_at: now - 1000, source: 'binance_aggTrades' });
  assert.deepEqual(eth, { pair: 'ETH/USDT', price: 200, observed_at: now - 1000, source: 'binance_aggTrades' });
});

test('cotation paper refuse une paire ambiguë ou injectée avant réseau', async t => {
  let calls = 0; t.mock.method(globalThis, 'fetch', async () => { calls++; throw Error('unexpected network'); });
  await assert.rejects(fetchPaperQuote('BTCUSDT'), /Explicit BASE\/QUOTE/);
  await assert.rejects(fetchPaperQuote('BTC/USDT&symbol=ETHBTC'), /Invalid market pair/);
  assert.equal(calls, 0);
});

test('CoinGecko seulement explicite: USD, intervalle réel, volume absent et temps converti', async t => {
  const end = Math.floor(now / 14_400_000) * 14_400_000;
  t.mock.method(globalThis, 'fetch', async (url: string | URL | Request) => {
    assert.equal(new URL(String(url)).hostname, 'api.coingecko.com');
    return Response.json([[end, 100, 110, 90, 105]]);
  });
  const result = await fetchCoinGeckoOhlc('BTC/USDT', '1h');
  assert.equal(result?.pair, 'BTC/USD'); assert.equal(result?.requested_pair, 'BTC/USDT');
  assert.equal(result?.interval, '4h'); assert.equal(result?.candles[0].volume, null);
  assert.equal(result?.candles[0].timestamp, end - 14_400_000);
});
