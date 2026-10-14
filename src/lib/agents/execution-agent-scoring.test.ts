// =============================================================================
// MIDAS — Execution Agent Tests (Scoring & Integration)
// Tests for R/R scoring tiers, slippage estimation, order type recommendations
// =============================================================================

import test from 'node:test';
import assert from 'node:assert/strict';
import type { Candle } from './types';

function candles(count = 10, basePrice = 50000): Candle[] {
  const now = Date.now();
  return Array.from({ length: count }, (_, _i) => ({
    timestamp: now - (count - _i) * 60_000,
    open: basePrice,
    high: basePrice + 100,
    low: basePrice - 100,
    close: basePrice + 50,
    volume: 1000000,
  }));
}

test('Excellent R/R (>= 2.0) receives score >= 8 and bullish signal', async (t) => {
  t.mock.module('./agent-bus', {
    namedExports: {
      publishHeartbeat: async () => {},
      publishSignal: async () => {},
    },
  });

  const { analyzeExecution } = await import(`./execution-agent.ts?case=${7}`);

  const result = await analyzeExecution({
    pair: 'BTC/USDT',
    action: 'buy',
    entry_price: 50000,
    stop_loss: 49000,
    take_profit: 52000,
    position_size_usd: 1000,
    candles: candles(),
  });

  assert.equal(result.signal, 'bullish');
  // AgentResult.score is on the -1..1 scale (same as all other agents), not 0-10
  assert.ok(result.score >= 0.3);
  assert.ok(result.reasoning.includes('2.00'));
  assert.ok(result.reasoning.includes('favorable'));
});

test('Good R/R (1.5-2.0) receives score 5-7 and bullish signal', async (t) => {
  t.mock.module('./agent-bus', {
    namedExports: {
      publishHeartbeat: async () => {},
      publishSignal: async () => {},
    },
  });

  const { analyzeExecution } = await import(`./execution-agent.ts?case=${8}`);

  // R/R = (51750 - 50000) / (50000 - 49000) = 1750 / 1000 = 1.75
  const result = await analyzeExecution({
    pair: 'BTC/USDT',
    action: 'buy',
    entry_price: 50000,
    stop_loss: 49000,
    take_profit: 51750,
    position_size_usd: 1000,
    candles: candles(),
  });

  assert.equal(result.signal, 'bullish');
  // Good R/R scores lower than excellent R/R but still positive (-1..1 scale)
  assert.ok(result.score > 0 && result.score < 0.3);
  assert.ok(result.reasoning.includes('1.75'));
});

test('Poor R/R (< 1.5) receives score <= 4 and bearish signal', async (t) => {
  t.mock.module('./agent-bus', {
    namedExports: {
      publishHeartbeat: async () => {},
      publishSignal: async () => {},
    },
  });

  const { analyzeExecution } = await import(`./execution-agent.ts?case=${9}`);

  // R/R = (51000 - 50000) / (50000 - 49000) = 1000 / 1000 = 1.0
  const result = await analyzeExecution({
    pair: 'BTC/USDT',
    action: 'buy',
    entry_price: 50000,
    stop_loss: 49000,
    take_profit: 51000,
    position_size_usd: 1000,
    candles: candles(),
  });

  assert.equal(result.signal, 'bearish');
  assert.ok(result.score < 0);
  assert.ok(result.reasoning.includes('1.00'));
  assert.ok(result.reasoning.includes('insuffisant'));
});

test('Labels candle-range slippage as a simulation assumption', async (t) => {
  t.mock.module('./agent-bus', {
    namedExports: {
      publishHeartbeat: async () => {},
      publishSignal: async () => {},
    },
  });

  const { analyzeExecution } = await import(`./execution-agent.ts?case=${10}`);

  // Create candles with high volatility (high - low = 500)
  const highVolatilityCandles = candles(10, 50000).map((c) => ({
    ...c,
    high: 50250,
    low: 49750,
  }));

  const result = await analyzeExecution({
    pair: 'BTC/USDT',
    action: 'buy',
    entry_price: 50000,
    stop_loss: 49000,
    take_profit: 52000,
    position_size_usd: 1000,
    candles: highVolatilityCandles,
  });

  assert.equal((result.data as Record<string, unknown>).price_basis, 'ohlc_simulation');
  assert.equal((result.data as Record<string, unknown>).executable, false);
  assert.ok(result.reasoning.includes('slippage'));
});

test('Low volatility cannot justify a maker route or rebate without executable quotes', async (t) => {
  t.mock.module('./agent-bus', {
    namedExports: {
      publishHeartbeat: async () => {},
      publishSignal: async () => {},
    },
  });

  const { analyzeExecution } = await import(`./execution-agent.ts?case=${11}`);

  // Low volatility candles
  const lowVolatilityCandles = candles(10, 50000).map((c) => ({
    ...c,
    high: 50010,
    low: 49990,
    close: 50000,
  }));

  const result = await analyzeExecution({
    pair: 'BTC/USDT',
    action: 'buy',
    entry_price: 50000,
    stop_loss: 49000,
    take_profit: 52000,
    position_size_usd: 1000,
    candles: lowVolatilityCandles,
  });

  assert.equal((result.data as Record<string, unknown>).executable, false);
  assert.ok(!/maker|rebate|-0[.,]025/.test(result.reasoning));
});

test('High candle volatility cannot promise an immediate executable market fill', async (t) => {
  t.mock.module('./agent-bus', {
    namedExports: {
      publishHeartbeat: async () => {},
      publishSignal: async () => {},
    },
  });

  const { analyzeExecution } = await import(`./execution-agent.ts?case=${12}`);

  // High volatility candles
  const highVolatilityCandles = candles(10, 50000).map((c) => ({
    ...c,
    high: 51000,
    low: 49000,
  }));

  const result = await analyzeExecution({
    pair: 'BTC/USDT',
    action: 'buy',
    entry_price: 50000,
    stop_loss: 49000,
    take_profit: 52000,
    position_size_usd: 500, // Small size
    candles: highVolatilityCandles,
  });

  assert.equal((result.data as Record<string, unknown>).executable, false);
  assert.ok(!/ordre market|immédiat/.test(result.reasoning));
});

test('Returns complete data structure with all required fields', async (t) => {
  t.mock.module('./agent-bus', {
    namedExports: {
      publishHeartbeat: async () => {},
      publishSignal: async () => {},
    },
  });

  const { analyzeExecution } = await import(`./execution-agent.ts?case=${13}`);

  const result = await analyzeExecution({
    pair: 'BTC/USDT',
    action: 'buy',
    entry_price: 50000,
    stop_loss: 49000,
    take_profit: 52000,
    position_size_usd: 1000,
    candles: candles(),
  });

  // Validate all required fields
  assert.ok(typeof result.agent_name === 'string');
  assert.ok(['neutral', 'bullish', 'bearish'].includes(result.signal));
  assert.ok(typeof result.score === 'number');
  assert.ok(typeof result.confidence === 'number');
  assert.ok(typeof result.reasoning === 'string');
  assert.ok(result.confidence >= 0 && result.confidence <= 1);
  assert.ok(result.score >= -10 && result.score <= 10);
  assert.ok(result.reasoning.length > 0);
});

test('A successful account-specific simulation never publishes to the global agent bus', async (t) => {
  let publishedSignal: unknown = null;

  t.mock.module('./agent-bus', {
    namedExports: {
      publishHeartbeat: async () => {},
      publishSignal: async (signal: unknown) => {
        publishedSignal = signal;
      },
    },
  });

  const { analyzeExecution } = await import(`./execution-agent.ts?case=${14}`);

  const result = await analyzeExecution({
    pair: 'BTC/USDT',
    action: 'buy',
    entry_price: 50000,
    stop_loss: 49000,
    take_profit: 52000,
    position_size_usd: 1000,
    candles: candles(),
  });

  assert.equal(publishedSignal, null, 'Account inputs must remain scoped to the caller');
  assert.equal(result.data.executable, false);
  assert.equal(result.data.price_basis, 'ohlc_simulation');
});
