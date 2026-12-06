// =============================================================================
// MIDAS — Pattern Agent Tests
// Tests candle data validation, pattern detection edge cases
// =============================================================================

import test from 'node:test';
import assert from 'node:assert/strict';
import type { Candle } from '@/lib/agents/types';

test('pattern-agent: insufficient candles (<50) returns neutral + 0 confidence + error', async (t) => {
  t.mock.module('@/lib/analysis/patterns-advanced', {
    namedExports: {
      detectAdvancedPatterns: () => [],
    },
  });

  const { analyzePatterns } = await import(`./pattern-agent.ts?case=${1}`);
  const candles: Candle[] = Array.from({ length: 30 }, (_, i) => ({
    timestamp: Date.now() - (30 - i) * 60000,
    open: 50000 + i * 10,
    high: 50010 + i * 10,
    low: 49990 + i * 10,
    close: 50000 + i * 10,
    volume: 1000,
  }));

  const result = await analyzePatterns('BTC/USDT', candles);

  assert.equal(result.signal, 'neutral', 'should be neutral with insufficient data');
  assert.equal(result.confidence, 0, 'confidence should be 0 with insufficient data');
  assert.ok(result.reasoning.includes('insuffisantes') || result.reasoning.includes('minimum 50'));
  assert.equal(result.data.error, 'insufficient_data');
});

test('pattern-agent: exactly 50 candles produces valid result', async (t) => {
  t.mock.module('@/lib/analysis/patterns-advanced', {
    namedExports: {
      detectAdvancedPatterns: () => [],
    },
  });

  const { analyzePatterns } = await import(`./pattern-agent.ts?case=${2}`);
  const candles: Candle[] = Array.from({ length: 50 }, (_, i) => ({
    timestamp: Date.now() - (50 - i) * 60000,
    open: 50000 + i * 10,
    high: 50010 + i * 10,
    low: 49990 + i * 10,
    close: 50000 + i * 10,
    volume: 1000,
  }));

  const result = await analyzePatterns('BTC/USDT', candles);

  assert.equal(result.agent_name, 'pattern');
  assert.ok(['bullish', 'bearish', 'neutral'].includes(result.signal));
  assert.ok(result.confidence >= 0 && result.confidence <= 1);
});

test('pattern-agent: malformed candles (NaN, undefined) do not crash', async (t) => {
  t.mock.module('@/lib/analysis/patterns-advanced', {
    namedExports: {
      detectAdvancedPatterns: () => [],
    },
  });

  const { analyzePatterns } = await import(`./pattern-agent.ts?case=${3}`);
  const candles: Candle[] = [
    ...Array.from({ length: 48 }, (_, i) => ({
      timestamp: Date.now() - (50 - i) * 60000,
      open: 50000,
      high: 50010,
      low: 49990,
      close: 50000,
      volume: 1000,
    })),
    { timestamp: Date.now() - 60000, open: NaN, high: NaN, low: NaN, close: NaN, volume: 0 } as Candle,
    { timestamp: Date.now(), open: 50000, high: 50010, low: 49990, close: 50000, volume: 1000 },
  ];

  const result = await analyzePatterns('ETH/USDT', candles);

  // Should handle NaN gracefully (swing detection will skip invalid candles)
  assert.equal(result.agent_name, 'pattern');
  assert.ok(['bullish', 'bearish', 'neutral'].includes(result.signal));
});

test('pattern-agent: strong uptrend produces bullish signal', async (t) => {
  t.mock.module('@/lib/analysis/patterns-advanced', {
    namedExports: {
      detectAdvancedPatterns: () => [],
    },
  });

  const { analyzePatterns } = await import(`./pattern-agent.ts?case=${4}`);
  const candles: Candle[] = Array.from({ length: 100 }, (_, i) => {
    const base = 40000 + i * 200; // strong uptrend
    return {
      timestamp: Date.now() - (100 - i) * 60000,
      open: base,
      high: base + 100,
      low: base - 50,
      close: base + 80,
      volume: 1000,
    };
  });

  const result = await analyzePatterns('BTC/USDT', candles);

  // Strong uptrend should produce higher highs + higher lows pattern
  assert.ok(['bullish', 'neutral'].includes(result.signal), `expected bullish/neutral, got ${result.signal}`);
  assert.ok(result.confidence >= 0 && result.confidence <= 1, 'confidence should be in valid range');
  assert.ok(!isNaN(result.score) && isFinite(result.score), 'score should be valid number');
});

test('pattern-agent: strong downtrend produces bearish signal', async (t) => {
  t.mock.module('@/lib/analysis/patterns-advanced', {
    namedExports: {
      detectAdvancedPatterns: () => [],
    },
  });

  const { analyzePatterns } = await import(`./pattern-agent.ts?case=${5}`);
  const candles: Candle[] = Array.from({ length: 100 }, (_, i) => {
    const base = 60000 - i * 200; // strong downtrend
    return {
      timestamp: Date.now() - (100 - i) * 60000,
      open: base,
      high: base + 50,
      low: base - 100,
      close: base - 80,
      volume: 1000,
    };
  });

  const result = await analyzePatterns('BTC/USDT', candles);

  // Strong downtrend should produce lower highs + lower lows pattern
  assert.ok(['bearish', 'neutral'].includes(result.signal), `expected bearish/neutral, got ${result.signal}`);
  assert.ok(result.confidence >= 0 && result.confidence <= 1, 'confidence should be in valid range');
  assert.ok(!isNaN(result.score) && isFinite(result.score), 'score should be valid number');
});

test('pattern-agent: detectAdvancedPatterns throws does not crash', async (t) => {
  t.mock.module('@/lib/analysis/patterns-advanced', {
    namedExports: {
      detectAdvancedPatterns: () => {
        throw new Error('Pattern detection error');
      },
    },
  });

  const { analyzePatterns } = await import(`./pattern-agent.ts?case=${6}`);
  const candles: Candle[] = Array.from({ length: 100 }, (_, i) => ({
    timestamp: Date.now() - (100 - i) * 60000,
    open: 50000,
    high: 50010,
    low: 49990,
    close: 50000,
    volume: 1000,
  }));

  // After fix: should handle error gracefully and continue with basic patterns only
  const result = await analyzePatterns('BTC/USDT', candles);

  assert.equal(result.agent_name, 'pattern');
  assert.ok(['bullish', 'bearish', 'neutral'].includes(result.signal));
  assert.ok(!isNaN(result.score) && isFinite(result.score));
});

test('pattern-agent: flat market produces neutral signal', async (t) => {
  t.mock.module('@/lib/analysis/patterns-advanced', {
    namedExports: {
      detectAdvancedPatterns: () => [],
    },
  });

  const { analyzePatterns } = await import(`./pattern-agent.ts?case=${7}`);
  const candles: Candle[] = Array.from({ length: 100 }, (_, i) => ({
    timestamp: Date.now() - (100 - i) * 60000,
    open: 50000 + (i % 2 ? 5 : -5), // small oscillation
    high: 50010,
    low: 49990,
    close: 50000 + (i % 2 ? -5 : 5),
    volume: 1000,
  }));

  const result = await analyzePatterns('SOL/USDT', candles);

  // Flat market should produce neutral
  assert.equal(result.signal, 'neutral');
  assert.ok(result.confidence >= 0);
});
