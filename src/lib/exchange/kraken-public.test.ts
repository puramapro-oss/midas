import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchKlines, fetchKlinesWithSource, fetchPaperQuote, pairToKrakenSymbol } from './kraken-public.ts';

const step = 3_600_000;
const openTime = () => Math.floor(Date.now() / step) * step - step;
const row = (time = openTime(), volume = '100') =>
  [time / 1000, '50000', '50100', '49900', '50050', '50020', volume, 10];
const envelope = (rows: unknown[], error: unknown[] = []) => ({ error, result: { XXBTZUSDT: rows, last: '1' } });

test('kraken-public maps the provider-specific BTC and DOGE asset codes', () => {
  assert.equal(pairToKrakenSymbol('BTC/USDT'), 'XBTUSDT');
  assert.equal(pairToKrakenSymbol('doge/usd'), 'XDGUSD');
  assert.throws(() => pairToKrakenSymbol('BTCUSDT'));
});

test('kraken-public accepts only a complete sequence of closed candles', async t => {
  const last = openTime();
  t.mock.method(globalThis, 'fetch', async () => Response.json(envelope([row(last - step), row(last), row(last + step)])));
  const candles = await fetchKlines('BTC/USDT', '1h', 2);
  assert.deepEqual(candles, [
    { timestamp: last - step, open: 50000, high: 50100, low: 49900, close: 50050, volume: 100 },
    { timestamp: last, open: 50000, high: 50100, low: 49900, close: 50050, volume: 100 },
  ]);
});

test('kraken-public rejects provider errors and incomplete histories', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json(envelope([], ['EQuery:Unknown asset pair'])));
  const result = await fetchKlinesWithSource('UNKNOWN/USDT', '1h', 2);
  assert.deepEqual(result.candles, []);
  assert.equal(result.source, 'none');
  assert.equal(result.read.state, 'failed');
  assert.equal(result.unavailable_reason, 'invalid_or_incomplete_candles');
});

test('kraken-public validates the timestamp of the last observed trade', async t => {
  const now = Date.now();
  t.mock.method(globalThis, 'fetch', async () => Response.json({ error: [], result: {
    XXBTZUSDT: [['50000', '0.01', (now - 1000) / 1000, 'b', 'm', '']], last: '1',
  } }));
  assert.deepEqual(await fetchPaperQuote('BTC/USDT'), {
    pair: 'BTC/USDT', price: 50000, observed_at: now - 1000, source: 'kraken_trades',
  });
});

test('kraken-public keeps timeout outcomes unknown and never retries as an order', async t => {
  let calls = 0;
  t.mock.method(globalThis, 'fetch', () => { calls++; return new Promise(() => {}); });
  const result = await fetchKlinesWithSource('BTC/USDT', '1h', 2, undefined, { timeoutMs: 10 });
  assert.equal(calls, 1);
  assert.equal(result.read.state, 'unknown');
  assert.deepEqual(result.candles, []);
});
