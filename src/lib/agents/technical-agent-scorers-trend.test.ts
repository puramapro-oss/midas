// =============================================================================
// MIDAS — Trend Scorers Tests
// Vérifie bounds, edge cases pour Bollinger, EMA, ADX
// =============================================================================

import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreBollinger, scoreEMACross, scoreEMA200Position, scoreADX } from './technical-agent-scorers-trend';

test('scoreBollinger — insufficient data returns neutral', () => {
  const result = scoreBollinger([]);

  assert.equal(result.signal, 'neutral');
  assert.equal(result.score, 0);
  assert.ok(result.interpretation.includes('insuffisantes'));
});

test('scoreBollinger — flat prices (upper === lower) returns neutral without NaN', () => {
  // 100 candles avec prix identiques
  const closes = Array(100).fill(50000);

  const result = scoreBollinger(closes);

  assert.equal(result.signal, 'neutral');
  assert.equal(result.score, 0);
  assert.ok(!isNaN(result.score), 'score should not be NaN');
  assert.ok(result.interpretation.includes('plats') || result.interpretation.includes('invalides'));
});

test('scoreBollinger — score is bounded to [-1, 1]', () => {
  // Données normales
  const closes = Array.from({ length: 100 }, (_, i) => 50000 + (i % 20) * 100);

  const result = scoreBollinger(closes);

  assert.ok(result.score >= -1.0 && result.score <= 1.0, `score ${result.score} should be in [-1, 1]`);
});

test('scoreEMACross — insufficient data returns neutral', () => {
  const result = scoreEMACross([]);

  assert.equal(result.signal, 'neutral');
  assert.equal(result.score, 0);
});

test('scoreEMACross — score is bounded to [-1, 1]', () => {
  const closes = Array.from({ length: 250 }, (_, i) => 50000 + (i % 50) * 100);

  const result = scoreEMACross(closes);

  assert.ok(result.score >= -1.0 && result.score <= 1.0, `score ${result.score} should be in [-1, 1]`);
});

test('scoreEMA200Position — insufficient data returns neutral', () => {
  const result = scoreEMA200Position([]);

  assert.equal(result.signal, 'neutral');
  assert.equal(result.score, 0);
});

test('scoreEMA200Position — score is bounded to [-1, 1]', () => {
  const closes = Array.from({ length: 250 }, (_, i) => 50000 + i * 10);

  const result = scoreEMA200Position(closes);

  assert.ok(result.score >= -1.0 && result.score <= 1.0, `score ${result.score} should be in [-1, 1]`);
});

test('scoreADX — insufficient data returns neutral', () => {
  const result = scoreADX([], [], []);

  assert.equal(result.signal, 'neutral');
  assert.equal(result.score, 0);
});

test('scoreADX — score is bounded to [-1, 1]', () => {
  const highs = Array.from({ length: 100 }, (_, i) => 50100 + (i % 20) * 50);
  const lows = Array.from({ length: 100 }, (_, i) => 49900 + (i % 20) * 50);
  const closes = Array.from({ length: 100 }, (_, i) => 50000 + (i % 20) * 50);

  const result = scoreADX(highs, lows, closes);

  assert.ok(result.score >= -1.0 && result.score <= 1.0, `score ${result.score} should be in [-1, 1]`);
});

test('scoreADX — returns numeric adx value', () => {
  const highs = Array.from({ length: 100 }, (_, i) => 50100 + (i % 20) * 50);
  const lows = Array.from({ length: 100 }, (_, i) => 49900 + (i % 20) * 50);
  const closes = Array.from({ length: 100 }, (_, i) => 50000 + (i % 20) * 50);

  const result = scoreADX(highs, lows, closes);

  assert.equal(typeof result.value, 'number');
  assert.ok(!isNaN(result.value as number));
});
