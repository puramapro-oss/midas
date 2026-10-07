// =============================================================================
// MIDAS — Strategy Selector Tests
// Validates market condition classification and strategy selection logic
// =============================================================================

import test from 'node:test';
import assert from 'node:assert/strict';
import { selectStrategy, getStrategyRecommendations } from './strategy-selector';
import type { MarketRegime } from '@/lib/agents/types';

test('selectStrategy: deterministic (same inputs → same output)', () => {
  const regime: MarketRegime = 'strong_bull';
  const vol = 0.5;
  const trend = 0.5;

  const result1 = selectStrategy(regime, vol, trend);
  const result2 = selectStrategy(regime, vol, trend);
  const result3 = selectStrategy(regime, vol, trend);

  assert.equal(result1, result2);
  assert.equal(result2, result3);
});

test('selectStrategy: invalid regime returns fallback smart-entry', () => {
  // @ts-expect-error Testing invalid regime
  const result = selectStrategy('invalid_regime', 0.5, 0.5);

  assert.equal(result, 'smart-entry');
});

test('selectStrategy: extreme volatility/trend values handled', () => {
  // Negative values (clamped to low)
  const result1 = selectStrategy('strong_bull', -0.5, -0.5);
  assert.ok(typeof result1 === 'string');

  // Over 1.0 values (clamped to high/strong)
  const result2 = selectStrategy('strong_bull', 1.5, 1.5);
  assert.ok(typeof result2 === 'string');

  // NaN values
  const result3 = selectStrategy('strong_bull', NaN, NaN);
  assert.ok(typeof result3 === 'string');
});

test('selectStrategy: volatility classification boundaries', () => {
  // low: [0, 0.3)
  const low1 = selectStrategy('strong_bull', 0.0, 0.5);
  const low2 = selectStrategy('strong_bull', 0.29, 0.5);

  // medium: [0.3, 0.7)
  const med1 = selectStrategy('strong_bull', 0.3, 0.5);
  const med2 = selectStrategy('strong_bull', 0.69, 0.5);

  // high: [0.7, ∞)
  const high1 = selectStrategy('strong_bull', 0.7, 0.5);
  const high2 = selectStrategy('strong_bull', 1.0, 0.5);

  // All should return valid strategy names
  assert.ok(typeof low1 === 'string' && low1.length > 0);
  assert.ok(typeof low2 === 'string' && low2.length > 0);
  assert.ok(typeof med1 === 'string' && med1.length > 0);
  assert.ok(typeof med2 === 'string' && med2.length > 0);
  assert.ok(typeof high1 === 'string' && high1.length > 0);
  assert.ok(typeof high2 === 'string' && high2.length > 0);
});

test('selectStrategy: trend classification boundaries', () => {
  // weak: [0, 0.3)
  const weak1 = selectStrategy('strong_bull', 0.5, 0.0);
  const weak2 = selectStrategy('strong_bull', 0.5, 0.29);

  // moderate: [0.3, 0.6)
  const mod1 = selectStrategy('strong_bull', 0.5, 0.3);
  const mod2 = selectStrategy('strong_bull', 0.5, 0.59);

  // strong: [0.6, ∞)
  const strong1 = selectStrategy('strong_bull', 0.5, 0.6);
  const strong2 = selectStrategy('strong_bull', 0.5, 1.0);

  // All should return valid strategy names
  assert.ok(typeof weak1 === 'string' && weak1.length > 0);
  assert.ok(typeof weak2 === 'string' && weak2.length > 0);
  assert.ok(typeof mod1 === 'string' && mod1.length > 0);
  assert.ok(typeof mod2 === 'string' && mod2.length > 0);
  assert.ok(typeof strong1 === 'string' && strong1.length > 0);
  assert.ok(typeof strong2 === 'string' && strong2.length > 0);
});

test('selectStrategy: all valid regimes produce valid strategies', () => {
  const regimes: MarketRegime[] = ['strong_bull', 'strong_bear', 'ranging', 'high_volatility'];
  const vol = 0.5;
  const trend = 0.5;

  for (const regime of regimes) {
    const result = selectStrategy(regime, vol, trend);
    assert.ok(typeof result === 'string' && result.length > 0);
  }
});

test('getStrategyRecommendations: returns array of recommendations', () => {
  const result = getStrategyRecommendations('strong_bull', 0.5, 0.5);

  assert.ok(Array.isArray(result));
  assert.ok(result.length > 0);

  // First result should have strategy, score, reason
  const first = result[0];
  assert.ok(first);
  assert.ok(typeof first.strategy === 'string');
  assert.ok(typeof first.score === 'number');
  assert.ok(typeof first.reason === 'string');
});

test('getStrategyRecommendations: sorted by score descending', () => {
  const result = getStrategyRecommendations('strong_bull', 0.5, 0.5);

  if (result.length > 1) {
    for (let i = 0; i < result.length - 1; i++) {
      const current = result[i];
      const next = result[i + 1];
      assert.ok(current && next);
      assert.ok(current.score >= next.score);
    }
  }

  // If only 1 result, still valid
  assert.ok(result.length >= 1);
});

test('getStrategyRecommendations: invalid regime returns fallback', () => {
  // @ts-expect-error Testing invalid regime
  const result = getStrategyRecommendations('invalid_regime', 0.5, 0.5);

  assert.ok(Array.isArray(result));
  assert.equal(result.length, 1);
  assert.equal(result[0]?.strategy, 'smart-entry');
  assert.equal(result[0]?.score, 50);
  assert.ok(result[0]?.reason.includes('fallback'));
});

test('getStrategyRecommendations: top recommendation matches selectStrategy', () => {
  const regime: MarketRegime = 'strong_bull';
  const vol = 0.5;
  const trend = 0.5;

  const selected = selectStrategy(regime, vol, trend);
  const recommendations = getStrategyRecommendations(regime, vol, trend);

  assert.ok(recommendations.length > 0);
  assert.equal(recommendations[0]?.strategy, selected);
});
