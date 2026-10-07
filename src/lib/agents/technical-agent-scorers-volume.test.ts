// =============================================================================
// MIDAS — Volume Scorers Tests
// Vérifie bounds pour OBV, Force Index, Elder Ray, Volume Profile
// =============================================================================

import test from 'node:test';
import assert from 'node:assert/strict';
import type { Candle } from '@/lib/agents/types';
import { scoreOBV, scoreForceIndex, scoreElderRay, scoreVolumeProfile } from './technical-agent-scorers-volume';
import { makeLcg, randRange } from '@/lib/test-utils/lcg';

function createCandles(count: number): Candle[] {
  return Array.from({ length: count }, (_, i) => ({
    timestamp: Date.now() - (count - i) * 60000,
    open: 50000 + (i % 20) * 50,
    high: 50100 + (i % 20) * 50,
    low: 49900 + (i % 20) * 50,
    close: 50000 + (i % 20) * 50,
    volume: 100 + Math.random() * 50,
  }));
}

test('scoreOBV — insufficient data returns neutral', () => {
  const result = scoreOBV([50000], [100]);

  assert.equal(result.signal, 'neutral');
  assert.equal(result.score, 0);
});

test('scoreOBV — score is bounded to [-1, 1]', () => {
  const closes = Array.from({ length: 100 }, (_, i) => 50000 + (i % 30) * 100);
  const volumes = Array.from({ length: 100 }, () => 100 + Math.random() * 50);

  const result = scoreOBV(closes, volumes);

  assert.ok(result.score >= -1.0 && result.score <= 1.0, `score ${result.score} should be in [-1, 1]`);
  assert.ok(!isNaN(result.score));
});

test('scoreForceIndex — score is bounded to [-1, 1]', () => {
  const candles = createCandles(100);

  const result = scoreForceIndex(candles);

  assert.ok(result.score >= -1.0 && result.score <= 1.0, `score ${result.score} should be in [-1, 1]`);
  assert.ok(!isNaN(result.score));
});

test('scoreElderRay — score is bounded to [-1, 1]', () => {
  const candles = createCandles(100);

  const result = scoreElderRay(candles);

  assert.ok(result.score >= -1.0 && result.score <= 1.0, `score ${result.score} should be in [-1, 1]`);
  assert.ok(!isNaN(result.score));
});

test('scoreVolumeProfile — score is bounded to [-1, 1]', () => {
  const candles = createCandles(100);

  const result = scoreVolumeProfile(candles);

  assert.ok(result.score >= -1.0 && result.score <= 1.0, `score ${result.score} should be in [-1, 1]`);
  assert.ok(!isNaN(result.score));
});

test('scoreOBV — persistent decline (negative cumulative OBV) is never misclassified as bullish (regression)', () => {
  // OBV cumulatif negatif et decroissant : current < smaOBV < 0. `smaOBV*1.05`
  // inversait le seuil (plus negatif = "plus haut" a tort) et pouvait classer
  // ce cas comme fortement bullish au lieu de bearish. Corrige 2026-10-07.
  const n = 100;
  const closes = Array.from({ length: n }, (_, i) => n - i); // strictement decroissant
  const volumes = Array(n).fill(100);

  const result = scoreOBV(closes, volumes);

  assert.equal(result.signal, 'bearish', `OBV en baisse persistante classe a tort ${result.signal}`);
  assert.ok(result.score < 0, `score ${result.score} devrait etre negatif`);
});

test('scoreOBV — property: signal direction matches current vs smaOBV regardless of sign (fuzz, LCG seed=31, 2000 tirages)', () => {
  const rng = makeLcg(31);
  const ROUNDS = 2000;

  for (let i = 0; i < ROUNDS; i++) {
    const n = 30;
    const direction = rng() < 0.5 ? 1 : -1; // tendance haussiere ou baissiere
    const startPrice = randRange(rng, 1, 100_000);
    const closes = Array.from({ length: n }, (_, j) => startPrice + direction * j * randRange(rng, 1, 100));
    const volumes = Array.from({ length: n }, () => randRange(rng, 1, 1000));

    const result = scoreOBV(closes, volumes);

    assert.ok(Number.isFinite(result.score), `score NaN/Inf at round ${i}`);
    assert.ok(result.score >= -1 && result.score <= 1, `score out of bounds at round ${i}: ${result.score}`);
    // Un signal bullish ne doit jamais etre renvoye en score negatif, et inversement
    if (result.signal === 'bullish') assert.ok(result.score > 0, `round ${i}: bullish with non-positive score ${result.score}`);
    if (result.signal === 'bearish') assert.ok(result.score < 0, `round ${i}: bearish with non-negative score ${result.score}`);
  }
});

test('scoreOBV — zero volume returns bounded score', () => {
  const closes = Array.from({ length: 50 }, () => 50000);
  const volumes = Array(50).fill(0);

  const result = scoreOBV(closes, volumes);

  // Devrait gérer gracieusement
  assert.ok(result.score >= -1.0 && result.score <= 1.0);
  assert.ok(!isNaN(result.score));
});

test('scoreForceIndex — single candle returns neutral or bounded', () => {
  const candles = createCandles(1);

  const result = scoreForceIndex(candles);

  // Peut être neutral ou un score valide, mais jamais unbounded
  assert.ok(result.score >= -1.0 && result.score <= 1.0);
  assert.ok(!isNaN(result.score));
});
