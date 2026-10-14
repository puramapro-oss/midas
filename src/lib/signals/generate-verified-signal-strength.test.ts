import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { CoordinatorDecision } from '@/lib/agents/types';

/*
 * FAULT INJECTION CAMPAIGN - MIDAS SIGNAL STRENGTH CLASSIFICATION
 *
 * Target function: signalStrength (internal to generateVerifiedSignal)
 *
 * Invariants:
 * 1. signalStrength thresholds at 0.4, 0.7, 0.85 (both positive and negative scores)
 * 2. Uses Math.abs for negative scores
 * 3. Returns 'weak', 'moderate', 'strong', or 'very_strong'
 */

test('signalStrength: weak signal for composite_score < 0.4', async (t) => {
  // Mock the module to access the non-exported signalStrength function
  t.mock.module('@/lib/ai/coordinator', {
    namedExports: {
      coordinate: async () => ({
        action: 'hold',
        pair: 'BTC/USDT',
        composite_score: 0.3,
        confidence: 0.5,
        entry_price: 50000,
        stop_loss: 49000,
        take_profit: 51000,
        position_size_pct: 2,
        strategy: 'swing',
        reasoning: 'Test',
        risk_reward_ratio: 1,
        approved_by_shield: true,
        agent_results: [],
        created_at: Date.now(),
      } as CoordinatorDecision),
    },
  });

  t.mock.module('@/lib/exchange/binance-public', {
    namedExports: {
      fetchKlinesWithSource: async () => ({
        candles: Array.from({ length: 200 }, (_, i) => ({
          timestamp: Date.now() - i * 3600000,
          open: 50000,
          high: 50100,
          low: 49900,
          close: 50050,
          volume: 100,
        })),
        source: 'binance',
      }),
      MIN_CANDLES: 200,
    },
  });

  const { generateVerifiedSignal } = await import(`@/lib/signals/generate-verified-signal?case=${1}`);
  const signal = await generateVerifiedSignal('BTC/USDT');

  assert.equal(signal.strength, 'weak', 'composite_score 0.3 → weak');
});

test('signalStrength: moderate signal for 0.4 <= composite_score < 0.7', async (t) => {
  t.mock.module('@/lib/ai/coordinator', {
    namedExports: {
      coordinate: async () => ({
        action: 'hold',
        pair: 'BTC/USDT',
        composite_score: 0.5,
        confidence: 0.6,
        entry_price: 50000,
        stop_loss: 49000,
        take_profit: 51000,
        position_size_pct: 2,
        strategy: 'swing',
        reasoning: 'Test',
        risk_reward_ratio: 1,
        approved_by_shield: true,
        agent_results: [],
        created_at: Date.now(),
      } as CoordinatorDecision),
    },
  });

  t.mock.module('@/lib/exchange/binance-public', {
    namedExports: {
      fetchKlinesWithSource: async () => ({
        candles: Array.from({ length: 200 }, (_, i) => ({
          timestamp: Date.now() - i * 3600000,
          open: 50000,
          high: 50100,
          low: 49900,
          close: 50050,
          volume: 100,
        })),
        source: 'binance',
      }),
      MIN_CANDLES: 200,
    },
  });

  const { generateVerifiedSignal } = await import(`@/lib/signals/generate-verified-signal?case=${2}`);
  const signal = await generateVerifiedSignal('BTC/USDT');

  assert.equal(signal.strength, 'moderate', 'composite_score 0.5 → moderate');
});

test('signalStrength: strong signal for 0.7 <= composite_score < 0.85', async (t) => {
  t.mock.module('@/lib/ai/coordinator', {
    namedExports: {
      coordinate: async () => ({
        action: 'hold',
        pair: 'BTC/USDT',
        composite_score: 0.75,
        confidence: 0.8,
        entry_price: 50000,
        stop_loss: 49000,
        take_profit: 51000,
        position_size_pct: 2,
        strategy: 'swing',
        reasoning: 'Test',
        risk_reward_ratio: 1,
        approved_by_shield: true,
        agent_results: [],
        created_at: Date.now(),
      } as CoordinatorDecision),
    },
  });

  t.mock.module('@/lib/exchange/binance-public', {
    namedExports: {
      fetchKlinesWithSource: async () => ({
        candles: Array.from({ length: 200 }, (_, i) => ({
          timestamp: Date.now() - i * 3600000,
          open: 50000,
          high: 50100,
          low: 49900,
          close: 50050,
          volume: 100,
        })),
        source: 'binance',
      }),
      MIN_CANDLES: 200,
    },
  });

  const { generateVerifiedSignal } = await import(`@/lib/signals/generate-verified-signal?case=${3}`);
  const signal = await generateVerifiedSignal('BTC/USDT');

  assert.equal(signal.strength, 'strong', 'composite_score 0.75 → strong');
});

test('signalStrength: very_strong signal for composite_score >= 0.85', async (t) => {
  t.mock.module('@/lib/ai/coordinator', {
    namedExports: {
      coordinate: async () => ({
        action: 'hold',
        pair: 'BTC/USDT',
        composite_score: 0.9,
        confidence: 0.95,
        entry_price: 50000,
        stop_loss: 49000,
        take_profit: 51000,
        position_size_pct: 2,
        strategy: 'swing',
        reasoning: 'Test',
        risk_reward_ratio: 1,
        approved_by_shield: true,
        agent_results: [],
        created_at: Date.now(),
      } as CoordinatorDecision),
    },
  });

  t.mock.module('@/lib/exchange/binance-public', {
    namedExports: {
      fetchKlinesWithSource: async () => ({
        candles: Array.from({ length: 200 }, (_, i) => ({
          timestamp: Date.now() - i * 3600000,
          open: 50000,
          high: 50100,
          low: 49900,
          close: 50050,
          volume: 100,
        })),
        source: 'binance',
      }),
      MIN_CANDLES: 200,
    },
  });

  const { generateVerifiedSignal } = await import(`@/lib/signals/generate-verified-signal?case=${4}`);
  const signal = await generateVerifiedSignal('BTC/USDT');

  assert.equal(signal.strength, 'very_strong', 'composite_score 0.9 → very_strong');
});

test('signalStrength: uses Math.abs for negative scores', async (t) => {
  t.mock.module('@/lib/ai/coordinator', {
    namedExports: {
      coordinate: async () => ({
        action: 'hold',
        pair: 'BTC/USDT',
        composite_score: -0.8,
        confidence: 0.85,
        entry_price: 50000,
        stop_loss: 51000,
        take_profit: 49000,
        position_size_pct: 2,
        strategy: 'swing',
        reasoning: 'Test',
        risk_reward_ratio: 1,
        approved_by_shield: true,
        agent_results: [],
        created_at: Date.now(),
      } as CoordinatorDecision),
    },
  });

  t.mock.module('@/lib/exchange/binance-public', {
    namedExports: {
      fetchKlinesWithSource: async () => ({
        candles: Array.from({ length: 200 }, (_, i) => ({
          timestamp: Date.now() - i * 3600000,
          open: 50000,
          high: 50100,
          low: 49900,
          close: 50050,
          volume: 100,
        })),
        source: 'binance',
      }),
      MIN_CANDLES: 200,
    },
  });

  const { generateVerifiedSignal } = await import(`@/lib/signals/generate-verified-signal?case=${5}`);
  const signal = await generateVerifiedSignal('BTC/USDT');

  // Math.abs(-0.8) = 0.8 → strong
  assert.equal(signal.strength, 'strong', 'composite_score -0.8 → Math.abs → 0.8 → strong');
});
