import test from 'node:test';
import assert from 'node:assert/strict';
import { historicalWindow } from './candle-contract.ts';
test('fenêtre exclusive arrondie sur bougies entières closes', () => {
  assert.deepEqual(historicalWindow(60_001, 240_001, '1m', 300_000), { first: 120_000, endExclusive: 240_000, count: 2, step: 60_000 });
});
test('bornes invalides/futures et limite 5000', () => {
  for (const [start, end] of [[0, 60_000], [120_000, 60_000], [60_000, 60_001], [60_000, 360_000], [NaN, 120_000]]) {
    assert.throws(() => historicalWindow(start, end, '1m', 300_000));
  }
  assert.equal(historicalWindow(60_000, 60_000 * 5001, '1m', 60_000 * 6000).count, 5000);
  assert.throws(() => historicalWindow(60_000, 60_000 * 5002, '1m', 60_000 * 6000));
});
