import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { fetchKlinesWithSource } from './binance-public.ts';

let clock = Date.now();
beforeEach(t => { assert.ok("mock" in t); clock += 3_600_000; t.mock.method(Date, 'now', () => clock); });

const STEP = 3_600_000;
const openTime = () => Math.floor(Date.now() / STEP) * STEP - STEP;
const row = (timestamp = openTime(), volume: unknown = '2') =>
  [timestamp, '100', '110', '90', '105', volume, timestamp + STEP - 1, '200', 2, '1', '100', '0'];

for (const status of [401, 403, 418, 429, 451]) {
  test(`refus ${status}: aucune autre origine et aucun résultat de substitution`, async (t) => {
    const calls: string[] = [];
    t.mock.method(globalThis, 'fetch', async (url: string | URL | Request) => {
      calls.push(String(url));
      return Response.json({ error: 'controlled refusal' }, { status });
    });
    const result = await fetchKlinesWithSource('BTC/USDT', '1h', 1);
    assert.equal(calls.length, 1);
    assert.ok(calls.every(url => new URL(url).origin === 'https://api.binance.com'));
    assert.equal(result.source, 'none');
    assert.deepEqual(result.candles, []);
  });
}

for (const [name, rows] of [
  ['volume invalide', () => [row(openTime(), 'NaN')]],
  ['timestamp invalide', () => [row(Number.NaN)]],
  ['doublon', () => [row(), row()]],
  ['trou', () => [row(openTime() - STEP * 2), row()]],
  ['désordre', () => [row(), row(openTime() - STEP)]],
  ['bougie incomplète', () => [row(openTime() + STEP)]],
  ['OHLC incohérent', () => [[openTime(), '100', '90', '95', '105', '1', openTime() + STEP - 1]]],
] as const) {
  test(`bougies rejetées intégralement: ${name}`, async (t) => {
    t.mock.method(globalThis, 'fetch', async () => Response.json(rows()));
    const result = await fetchKlinesWithSource('BTC/USDT', '1h', 10);
    assert.deepEqual(result.candles, []);
    assert.equal(result.source, 'none');
  });
}

test('bougie valide: préserver OHLC, volume nul et timestamp fournisseur', async (t) => {
  const timestamp = openTime();
  t.mock.method(globalThis, 'fetch', async () => Response.json([row(timestamp, '0')]));
  const result = await fetchKlinesWithSource('BTC/USDT', '1h', 1);
  assert.equal(result.source, 'binance');
  assert.deepEqual(result.candles, [{ timestamp, open: 100, high: 110, low: 90, close: 105, volume: 0 }]);
});
