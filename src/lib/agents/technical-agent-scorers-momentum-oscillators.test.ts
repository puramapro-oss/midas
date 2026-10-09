// =============================================================================
// MIDAS — Momentum Oscillators Tests
// Vérifie bounds, edge cases pour RSI, MACD, Stochastic, CCI
// =============================================================================

import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreRSI, scoreMACD, scoreStochastic, scoreCCI } from './technical-agent-scorers-momentum-oscillators';

test('scoreRSI — insufficient data returns neutral', () => {
  const result = scoreRSI([]);

  assert.equal(result.signal, 'neutral');
  assert.equal(result.score, 0);
  assert.ok(result.interpretation.includes('insuffisantes'));
});

test('scoreRSI — score is bounded to [-1, 1]', () => {
  const closes = Array.from({ length: 100 }, (_, i) => 50000 + (i % 30) * 200);

  const result = scoreRSI(closes);

  assert.ok(result.score >= -1.0 && result.score <= 1.0, `score ${result.score} should be in [-1, 1]`);
  assert.ok(!isNaN(result.score), 'score should not be NaN');
});

test('scoreRSI — flat prices returns neutral or bounded score', () => {
  const closes = Array(100).fill(50000);

  const result = scoreRSI(closes);

  // Peut être neutral ou avoir un score bas, mais jamais NaN ou unbounded
  assert.ok(result.score >= -1.0 && result.score <= 1.0);
  assert.ok(!isNaN(result.score));
});

test('scoreMACD — insufficient data returns neutral', () => {
  const result = scoreMACD([]);

  assert.equal(result.signal, 'neutral');
  assert.equal(result.score, 0);
});

test('scoreMACD — score is bounded to [-1, 1]', () => {
  const closes = Array.from({ length: 100 }, (_, i) => 50000 + Math.sin(i / 10) * 1000);

  const result = scoreMACD(closes);

  assert.ok(result.score >= -1.0 && result.score <= 1.0, `score ${result.score} should be in [-1, 1]`);
  assert.ok(!isNaN(result.score));
});

test('scoreStochastic — insufficient data returns neutral', () => {
  const result = scoreStochastic([], [], []);

  assert.equal(result.signal, 'neutral');
  assert.equal(result.score, 0);
});

test('scoreStochastic — score is bounded to [-1, 1]', () => {
  const highs = Array.from({ length: 100 }, (_, i) => 50100 + (i % 20) * 50);
  const lows = Array.from({ length: 100 }, (_, i) => 49900 + (i % 20) * 50);
  const closes = Array.from({ length: 100 }, (_, i) => 50000 + (i % 20) * 50);

  const result = scoreStochastic(highs, lows, closes);

  assert.ok(result.score >= -1.0 && result.score <= 1.0, `score ${result.score} should be in [-1, 1]`);
});

test('scoreCCI — insufficient data returns neutral', () => {
  const result = scoreCCI([], [], []);

  assert.equal(result.signal, 'neutral');
  assert.equal(result.score, 0);
});

test('scoreCCI — score is bounded to [-1, 1]', () => {
  const highs = Array.from({ length: 100 }, (_, i) => 50100 + (i % 25) * 40);
  const lows = Array.from({ length: 100 }, (_, i) => 49900 + (i % 25) * 40);
  const closes = Array.from({ length: 100 }, (_, i) => 50000 + (i % 25) * 40);

  const result = scoreCCI(highs, lows, closes);

  assert.ok(result.score >= -1.0 && result.score <= 1.0, `score ${result.score} should be in [-1, 1]`);
  assert.ok(!isNaN(result.score));
});

test('scoreRSI — extreme oversold returns high bullish score', () => {
  // Simuler RSI très bas (prix baissent fortement)
  const closes = Array.from({ length: 100 }, (_, i) => 50000 - i * 100);

  const result = scoreRSI(closes);

  // RSI devrait être bas, signal bullish
  if (typeof result.value === 'number' && result.value < 30) {
    assert.equal(result.signal, 'bullish');
    assert.ok(result.score > 0);
  }
});

test('scoreRSI — extreme overbought returns high bearish score', () => {
  // Simuler RSI très haut (prix montent fortement)
  const closes = Array.from({ length: 100 }, (_, i) => 50000 + i * 100);

  const result = scoreRSI(closes);

  // RSI devrait être haut, signal bearish
  if (typeof result.value === 'number' && result.value > 70) {
    assert.equal(result.signal, 'bearish');
    assert.ok(result.score < 0);
  }
});
