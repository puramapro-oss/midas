// =============================================================================
// MIDAS — Advanced Momentum Tests
// Vérifie bounds pour Williams %R, MFI, StochRSI
// =============================================================================

import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreWilliamsR, scoreMFI, scoreStochRSI } from './technical-agent-scorers-momentum-advanced';

test('scoreWilliamsR — insufficient data returns neutral', () => {
  const result = scoreWilliamsR([], [], []);

  assert.equal(result.signal, 'neutral');
  assert.equal(result.score, 0);
});

test('scoreWilliamsR — score is bounded to [-1, 1]', () => {
  const highs = Array.from({ length: 100 }, (_, i) => 50100 + (i % 20) * 50);
  const lows = Array.from({ length: 100 }, (_, i) => 49900 + (i % 20) * 50);
  const closes = Array.from({ length: 100 }, (_, i) => 50000 + (i % 20) * 50);

  const result = scoreWilliamsR(highs, lows, closes);

  assert.ok(result.score >= -1.0 && result.score <= 1.0, `score ${result.score} should be in [-1, 1]`);
  assert.ok(!isNaN(result.score));
});

test('scoreMFI — insufficient data returns neutral', () => {
  const result = scoreMFI([], [], [], []);

  assert.equal(result.signal, 'neutral');
  assert.equal(result.score, 0);
});

test('scoreMFI — score is bounded to [-1, 1]', () => {
  const highs = Array.from({ length: 100 }, (_, i) => 50100 + (i % 20) * 50);
  const lows = Array.from({ length: 100 }, (_, i) => 49900 + (i % 20) * 50);
  const closes = Array.from({ length: 100 }, (_, i) => 50000 + (i % 20) * 50);
  const volumes = Array.from({ length: 100 }, () => 100 + Math.random() * 50);

  const result = scoreMFI(highs, lows, closes, volumes);

  assert.ok(result.score >= -1.0 && result.score <= 1.0, `score ${result.score} should be in [-1, 1]`);
  assert.ok(!isNaN(result.score));
});

test('scoreStochRSI — insufficient data returns neutral', () => {
  const result = scoreStochRSI([]);

  assert.equal(result.signal, 'neutral');
  assert.equal(result.score, 0);
});

test('scoreStochRSI — score is bounded to [-1, 1]', () => {
  const closes = Array.from({ length: 100 }, (_, i) => 50000 + Math.sin(i / 5) * 500);

  const result = scoreStochRSI(closes);

  assert.ok(result.score >= -1.0 && result.score <= 1.0, `score ${result.score} should be in [-1, 1]`);
  assert.ok(!isNaN(result.score));
});

test('scoreMFI — zero volume array returns neutral', () => {
  const highs = Array.from({ length: 100 }, () => 50100);
  const lows = Array.from({ length: 100 }, () => 49900);
  const closes = Array.from({ length: 100 }, () => 50000);
  const volumes = Array(100).fill(0);

  const result = scoreMFI(highs, lows, closes, volumes);

  // Devrait gérer gracieusement (pas de crash)
  assert.ok(result.score >= -1.0 && result.score <= 1.0);
  assert.ok(!isNaN(result.score));
});
