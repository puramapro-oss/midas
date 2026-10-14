import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { CoordinatorDecision } from '@/lib/agents/types';

/*
 * FAULT INJECTION CAMPAIGN - MIDAS VERIFIED SIGNAL GENERATION
 *
 * Target function: generateVerifiedSignal (end-to-end signal builder)
 *
 * Invariants:
 * 1. Insufficient candles (<MIN_CANDLES) throws before coordinator call
 * 2. agent() helper never throws, returns null for missing agent
 * 3. entry_price falls back to last candle close when decision.entry_price is falsy
 * 4. No NaN/Infinity propagates from candle data to signal
 * 5. expires_at is ~4h in the future
 */

test('generateVerifiedSignal: throws on insufficient candles', async (t) => {
  t.mock.module('@/lib/ai/coordinator', {
    namedExports: {
      coordinate: async () => {
        throw new Error('Should not be called when candles insufficient');
      },
    },
  });

  t.mock.module('@/lib/exchange/binance-public', {
    namedExports: {
      fetchKlinesWithSource: async () => ({
        candles: Array.from({ length: 50 }, (_, i) => ({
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

  const { generateVerifiedSignal } = await import(`@/lib/signals/generate-verified-signal?case=${6}`);

  await assert.rejects(
    async () => {
      await generateVerifiedSignal('BTC/USDT');
    },
    /donnees marche insuffisantes/,
    'Should throw when candles.length < MIN_CANDLES',
  );
});

test('generateVerifiedSignal: agent() helper returns null for missing agent', async (t) => {
  t.mock.module('@/lib/ai/coordinator', {
    namedExports: {
      coordinate: async () =>
        ({
          action: 'hold',
          composite_score: 0.5,
          confidence: 0.6,
          entry_price: 50000,
          stop_loss: 49000,
          take_profit: 52000,
          position_size_pct: 2,
          strategy: 'swing',
          reasoning: 'Test reasoning',
          risk_reward_ratio: 2,
          approved_by_shield: true,
          agent_results: [
            {
              agent_name: 'technical',
              signal: 'bullish',
              score: 0.7,
              confidence: 0.8,
              reasoning: 'Technical analysis',
              data: {},
              timestamp: new Date(),
            },
            // sentiment and onchain are missing
          ],
        }) as CoordinatorDecision,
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

  const { generateVerifiedSignal } = await import(`@/lib/signals/generate-verified-signal?case=${7}`);
  const signal = await generateVerifiedSignal('BTC/USDT');

  assert.equal(signal.technical_score, 0.7, 'technical agent found');
  assert.equal(signal.sentiment_score, null, 'sentiment agent not found → null');
  assert.equal(signal.onchain_score, null, 'onchain agent not found → null');
});

test('generateVerifiedSignal: entry_price falls back to last candle close', async (t) => {
  t.mock.module('@/lib/ai/coordinator', {
    namedExports: {
      coordinate: async () => ({
        action: 'hold',
        pair: 'BTC/USDT',
        composite_score: 0.5,
        confidence: 0.6,
        entry_price: 0, // falsy - should trigger fallback
        stop_loss: 49000,
        take_profit: 51000,
        position_size_pct: 2,
        strategy: 'swing',
        reasoning: 'Test reasoning',
        risk_reward_ratio: 0,
        approved_by_shield: true,
        agent_results: [],
        created_at: Date.now(),
      }) as CoordinatorDecision,
    },
  });

  const LAST_CANDLE_CLOSE = 51234.56;

  t.mock.module('@/lib/exchange/binance-public', {
    namedExports: {
      fetchKlinesWithSource: async () => ({
        candles: [
          ...Array.from({ length: 199 }, (_, i) => ({
            timestamp: Date.now() - (200 - i) * 3600000,
            open: 50000,
            high: 50100,
            low: 49900,
            close: 50050,
            volume: 100,
          })),
          {
            timestamp: Date.now(),
            open: 51000,
            high: 51500,
            low: 50800,
            close: LAST_CANDLE_CLOSE,
            volume: 200,
          },
        ],
        source: 'binance',
      }),
      MIN_CANDLES: 200,
    },
  });

  const { generateVerifiedSignal } = await import(`@/lib/signals/generate-verified-signal?case=${8}`);
  const signal = await generateVerifiedSignal('BTC/USDT');

  assert.equal(
    signal.entry_price,
    LAST_CANDLE_CLOSE,
    'entry_price should fall back to last candle close when decision.entry_price is falsy',
  );
});

test('generateVerifiedSignal: returns correct structure', async (t) => {
  t.mock.module('@/lib/ai/coordinator', {
    namedExports: {
      coordinate: async () =>
        ({
          action: 'buy',
          pair: 'BTC/USDT',
          composite_score: 0.75,
          confidence: 0.85,
          entry_price: 50000,
          stop_loss: 49000,
          take_profit: 52000,
          position_size_pct: 2.5,
          strategy: 'momentum',
          reasoning: 'Strong bullish momentum',
          risk_reward_ratio: 2.04,
          approved_by_shield: true,
          agent_results: [
            {
              agent_name: 'technical',
              signal: 'bullish',
              score: 0.8,
              confidence: 0.9,
              reasoning: 'MA crossover',
              data: {},
              timestamp: new Date(),
            },
          ],
        }) as CoordinatorDecision,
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
        source: 'vps_proxy',
      }),
      MIN_CANDLES: 200,
    },
  });

  const { generateVerifiedSignal } = await import(`@/lib/signals/generate-verified-signal?case=${9}`);
  const signal = await generateVerifiedSignal('BTC/USDT');

  assert.equal(signal.pair, 'BTC/USDT', 'pair');
  assert.equal(signal.exchange, 'vps_proxy', 'source from fetchKlinesWithSource');
  assert.equal(signal.direction, 'buy', 'action from coordinator');
  assert.equal(signal.strength, 'strong', '0.75 → strong');
  assert.equal(signal.composite_score, 0.75, 'composite_score');
  assert.equal(signal.confidence, 85, 'confidence rounded to %');
  assert.equal(signal.entry_price, 50000, 'entry_price');
  assert.equal(signal.stop_loss, 49000, 'stop_loss');
  assert.equal(signal.take_profit, 52000, 'take_profit');
  assert.equal(signal.risk_reward_ratio, 2.04, 'risk_reward_ratio');
  assert.equal(signal.timeframe, '4h', 'timeframe');
  assert.equal(signal.strategy_recommended, 'momentum', 'strategy');
  assert.equal(signal.reasoning, 'Strong bullish momentum', 'reasoning');
  assert.equal(signal.is_active, true, 'is_active');
  assert(typeof signal.expires_at === 'string', 'expires_at is ISO string');
  assert.equal(signal.indicators.source, 'vps_proxy', 'indicators.source');
  assert.equal(signal.indicators.candle_count, 200, 'indicators.candle_count');
  assert.equal(signal.indicators.approved_by_shield, true, 'indicators.approved_by_shield');
  assert.equal(signal.indicators.position_size_pct, 2.5, 'indicators.position_size_pct');
  assert(Array.isArray(signal.indicators.agents), 'indicators.agents is array');
});

test('generateVerifiedSignal: expires_at is ~4h in future', async (t) => {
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
      }) as CoordinatorDecision,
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

  const before = Date.now();
  const { generateVerifiedSignal } = await import(`@/lib/signals/generate-verified-signal?case=${10}`);
  const signal = await generateVerifiedSignal('BTC/USDT');
  const after = Date.now();

  const expiresMs = new Date(signal.expires_at).getTime();
  const fourHoursMs = 4 * 60 * 60 * 1000;

  assert(expiresMs >= before + fourHoursMs, 'expires_at is at least 4h from now');
  assert(expiresMs <= after + fourHoursMs + 1000, 'expires_at is within 1s of 4h from now');
});
