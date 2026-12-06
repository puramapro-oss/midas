// =============================================================================
// MIDAS — Elder Indicators Tests
// Regression : NaN ne doit jamais fuiter via `?? 0`/`?? 50` (ne rattrape pas NaN)
// =============================================================================

import test from 'node:test';
import assert from 'node:assert/strict';
import type { Candle } from '@/lib/agents/types';
import { calculateStochRSI, calculateForceIndex, calculateElderRay } from './elder';
import { makeLcg, randRange } from '@/lib/test-utils/lcg';

function createCandles(count: number, overrides?: Partial<Candle>[]): Candle[] {
  return Array.from({ length: count }, (_, i) => ({
    timestamp: Date.now() - (count - i) * 60000,
    open: 50000 + (i % 20) * 50,
    high: 50100 + (i % 20) * 50,
    low: 49900 + (i % 20) * 50,
    close: 50000 + (i % 20) * 50,
    volume: 100 + (i % 10) * 5,
    ...(overrides?.[i] ?? {}),
  }));
}

test('calculateForceIndex: a single NaN close never leaks into `last` (regression)', () => {
  const candles = createCandles(30);
  candles[15] = { ...candles[15], close: NaN };

  const result = calculateForceIndex(candles);

  assert.ok(Number.isFinite(result.last), `last leaked non-finite: ${result.last}`);
});

test('calculateElderRay: a single NaN close never leaks into lastBull/lastBear (regression)', () => {
  const candles = createCandles(30);
  candles[10] = { ...candles[10], close: NaN };

  const result = calculateElderRay(candles);

  assert.ok(Number.isFinite(result.lastBull), `lastBull leaked non-finite: ${result.lastBull}`);
  assert.ok(Number.isFinite(result.lastBear), `lastBear leaked non-finite: ${result.lastBear}`);
});

test('calculateStochRSI: a single NaN close never leaks into lastK/lastD (regression)', () => {
  const closes = Array.from({ length: 40 }, (_, i) => 50000 + (i % 15) * 100);
  closes[20] = NaN;

  const result = calculateStochRSI(closes);

  assert.ok(Number.isFinite(result.lastK), `lastK leaked non-finite: ${result.lastK}`);
  assert.ok(Number.isFinite(result.lastD), `lastD leaked non-finite: ${result.lastD}`);
});

test('property: NaN/Infinity never leak through elder indicators (fuzz, LCG seed=41, 1000 tirages)', () => {
  const rng = makeLcg(41);
  const ROUNDS = 1000;

  for (let i = 0; i < ROUNDS; i++) {
    const n = 40;
    const candles = createCandles(n);
    // Corrompt une bougie aleatoire avec une valeur speciale
    const corruptIdx = Math.floor(randRange(rng, 0, n));
    const specials = [NaN, Infinity, -Infinity, 0];
    const specialVal = specials[Math.floor(rng() * specials.length)]!;
    candles[corruptIdx] = { ...candles[corruptIdx], close: specialVal, volume: Math.abs(specialVal) || candles[corruptIdx].volume };

    const closes = candles.map((c) => c.close);
    const stoch = calculateStochRSI(closes);
    const force = calculateForceIndex(candles);
    const elderRay = calculateElderRay(candles);

    assert.ok(Number.isFinite(stoch.lastK), `stoch.lastK NaN/Inf at round ${i}`);
    assert.ok(Number.isFinite(stoch.lastD), `stoch.lastD NaN/Inf at round ${i}`);
    assert.ok(Number.isFinite(force.last), `force.last NaN/Inf at round ${i}`);
    assert.ok(Number.isFinite(elderRay.lastBull), `elderRay.lastBull NaN/Inf at round ${i}`);
    assert.ok(Number.isFinite(elderRay.lastBear), `elderRay.lastBear NaN/Inf at round ${i}`);
  }
});
