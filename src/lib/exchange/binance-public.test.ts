import test from 'node:test';
import assert from 'node:assert/strict';
import { pairToSymbol, fetchKlines, fetchKlinesWithSource } from './binance-public.ts';

// Historical fault-injection coverage, reconciled with the exact closed-candle
// contract. Every response is controlled; no provider or proxy is contacted.
const step = 3_600_000;
const openTime = () => Math.floor(Date.now() / step) * step - step;
const row = (time = openTime(), volume = '100') =>
  [time, '50000', '50100', '49900', '50050', volume, time + step - 1];

test('binance-public: pairToSymbol preserves explicit base/quote', () => {
  assert.equal(pairToSymbol('BTC/USDT'), 'BTCUSDT');
  assert.equal(pairToSymbol('eth/usdt'), 'ETHUSDT');
  assert.equal(pairToSymbol('SOL/USDT'), 'SOLUSDT');
});

test('binance-public: valid controlled data preserves complete values', async t => {
  const timestamp = openTime();
  t.mock.method(globalThis, 'fetch', async () => Response.json([row(timestamp - step), row(timestamp)]));
  const result = await fetchKlines('BTC/USDT', '1h', 2);
  assert.equal(result.length, 2);
  assert.deepEqual(result[1], { timestamp, open: 50000, high: 50100, low: 49900, close: 50050, volume: 100 });
});

test('binance-public: unknown pair refusal keeps requested source and currency', async t => {
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string | URL | Request) => { calls.push(String(url)); return Response.json({ code: -1121 }, { status: 400 }); });
  const result = await fetchKlinesWithSource('UNKNOWN/USDT', '1h', 200);
  assert.deepEqual(result.candles, []);
  assert.equal(result.source, 'none');
  assert.equal(result.pair, 'UNKNOWN/USDT');
  assert.equal(result.quote_currency, 'USDT');
  assert.equal(calls.length, 1);
  assert.equal(new URL(calls[0]).origin, 'https://api.binance.com');
});

test('binance-public: NaN/Infinity rejects the entire series without hiding holes', async t => {
  let rows: unknown[] = [];
  t.mock.method(globalThis, 'fetch', async () => Response.json(rows));
  for (const [index, value] of [[1, 'invalid'], [2, 'NaN'], [3, 'Infinity'], [4, 'not-a-number']] as const) {
    const invalid = row(); invalid[index] = value;
    rows = [row(openTime() - step), invalid];
    assert.deepEqual(await fetchKlines('BTC/USDT', '1h', 2), []);
  }
});

test('binance-public: timeout bounds an uncooperative fetch and leaves result unknown', async t => {
  let calls = 0;
  t.mock.method(globalThis, 'fetch', () => { calls++; return new Promise(() => {}); });
  const started = performance.now();
  const result = await fetchKlinesWithSource('BTC/USDT', '1h', 10, undefined, { timeoutMs: 10 });
  assert.ok(performance.now() - started < 1000);
  assert.equal(calls, 1);
  assert.equal(result.read.state, 'unknown');
  assert.equal(result.read.reason, 'timeout');
  assert.deepEqual(result.candles, []);
});

test('binance-public: malformed JSON is an explicit failed result', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response('{', { status: 200 }));
  const result = await fetchKlinesWithSource('BTC/USDT', '1h', 10);
  assert.deepEqual(result.candles, []);
  assert.equal(result.read.state, 'failed');
});

test('binance-public: 500 retries twice on the same origin then fails', async t => {
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string | URL | Request) => { calls.push(String(url)); return new Response(null, { status: 500 }); });
  const result = await fetchKlinesWithSource('BTC/USDT', '1h', 10);
  assert.deepEqual(result.candles, []);
  assert.equal(result.read.state, 'failed');
  assert.equal(calls.length, 2);
  assert.equal(calls[0], calls[1]);
});

test('binance-public: 451 never relays through a proxy or another provider', async t => {
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string | URL | Request) => { calls.push(String(url)); return new Response(null, { status: 451 }); });
  const result = await fetchKlinesWithSource('BTC/USDT', '1h', 10);
  assert.equal(calls.length, 1);
  assert.equal(new URL(calls[0]).origin, 'https://api.binance.com');
  assert.equal(result.read.status, 451);
  assert.equal(result.source, 'none');
});

test('binance-public: empty success body differs from network uncertainty', async t => {
  let fail = false;
  t.mock.method(globalThis, 'fetch', async () => { if (fail) throw new TypeError('controlled network error'); return Response.json([]); });
  const empty = await fetchKlinesWithSource('BTC/USDT', '1h', 10);
  fail = true;
  const network = await fetchKlinesWithSource('BTC/USDT', '1h', 10);
  assert.deepEqual(empty.candles, []); assert.deepEqual(network.candles, []);
  assert.equal(empty.read.state, 'failed');
  assert.equal(empty.unavailable_reason, 'invalid_or_incomplete_candles');
  assert.equal(network.read.state, 'unknown');
});

test('binance-public: zero volume remains valid', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json([row(openTime(), '0')]));
  const candles = await fetchKlines('BTC/USDT', '1h', 1);
  assert.equal(candles.length, 1);
  assert.equal(candles[0].volume, 0);
});
