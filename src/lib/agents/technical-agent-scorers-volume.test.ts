// =============================================================================
// MIDAS — Volume Scorers Tests
// Vérifie bounds pour OBV, Force Index, Elder Ray, Volume Profile
// =============================================================================

import test from 'node:test';
import assert from 'node:assert/strict';
import type { Candle } from '@/lib/agents/types';
import { scoreOBV, scoreForceIndex, scoreElderRay, scoreVolumeProfile } from './technical-agent-scorers-volume';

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
