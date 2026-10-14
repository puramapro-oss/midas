// =============================================================================
// MIDAS — Execution Agent Tests (Validation)
// Tests for input validation, SL/TP coherence, and R/R computation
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

test('HOLD action returns neutral signal with confidence 1.0', async (t) => {
  t.mock.module('./agent-bus', {
    namedExports: {
      publishHeartbeat: async () => {},
      publishSignal: async () => {},
    },
  });

  const { analyzeExecution } = await import(`./execution-agent.ts?case=${1}`);

  const result = await analyzeExecution({
    pair: 'BTC/USDT',
    action: 'hold',
    entry_price: 0,
    stop_loss: 0,
    take_profit: 0,
    position_size_usd: 0,
    candles: candles(),
  });

  assert.equal(result.signal, 'neutral');
  assert.equal(result.score, 0);
  assert.equal(result.confidence, 1);
  assert.ok(result.reasoning.includes('HOLD'));
  assert.equal(result.agent_name, 'execution');
});

test('Insufficient candles (<5) returns low confidence with warning', async (t) => {
  t.mock.module('./agent-bus', {
    namedExports: {
      publishHeartbeat: async () => {},
      publishSignal: async () => {},
    },
  });

  const { analyzeExecution } = await import(`./execution-agent.ts?case=${2}`);

  const result = await analyzeExecution({
    pair: 'BTC/USDT',
    action: 'buy',
    entry_price: 50000,
    stop_loss: 49000,
    take_profit: 52000,
    position_size_usd: 1000,
    candles: candles(3),
  });

  assert.equal(result.confidence, 0.2);
  assert.ok(result.reasoning.includes('insuffisantes'));
});

test('Rejects BUY with invalid SL/TP (SL >= entry or TP <= entry)', async (t) => {
  t.mock.module('./agent-bus', {
    namedExports: {
      publishHeartbeat: async () => {},
      publishSignal: async () => {},
    },
  });

  const { analyzeExecution } = await import(`./execution-agent.ts?case=${3}`);

  // SL above entry for BUY
  let result = await analyzeExecution({
    pair: 'BTC/USDT',
    action: 'buy',
    entry_price: 50000,
    stop_loss: 51000, // Invalid: SL > entry
    take_profit: 52000,
    position_size_usd: 1000,
    candles: candles(),
  });

  assert.equal(result.signal, 'bearish');
  assert.ok(result.score < 0);
  assert.ok(result.reasoning.includes('incohérents'));
  assert.equal(result.confidence, 0.9);

  // TP below entry for BUY
  result = await analyzeExecution({
    pair: 'BTC/USDT',
    action: 'buy',
    entry_price: 50000,
    stop_loss: 49000,
    take_profit: 49500, // Invalid: TP < entry
    position_size_usd: 1000,
    candles: candles(),
  });

  assert.equal(result.signal, 'bearish');
  assert.ok(result.reasoning.includes('incohérents'));
});

test('Rejects SELL with invalid SL/TP (SL <= entry or TP >= entry)', async (t) => {
  t.mock.module('./agent-bus', {
    namedExports: {
      publishHeartbeat: async () => {},
      publishSignal: async () => {},
    },
  });

  const { analyzeExecution } = await import(`./execution-agent.ts?case=${4}`);

  // SL below entry for SELL
  let result = await analyzeExecution({
    pair: 'BTC/USDT',
    action: 'sell',
    entry_price: 50000,
    stop_loss: 49000, // Invalid: SL < entry
    take_profit: 48000,
    position_size_usd: 1000,
    candles: candles(),
  });

  assert.equal(result.signal, 'bearish');
  assert.ok(result.reasoning.includes('incohérents'));

  // TP above entry for SELL
  result = await analyzeExecution({
    pair: 'BTC/USDT',
    action: 'sell',
    entry_price: 50000,
    stop_loss: 51000,
    take_profit: 50500, // Invalid: TP > entry
    position_size_usd: 1000,
    candles: candles(),
  });

  assert.equal(result.signal, 'bearish');
  assert.ok(result.reasoning.includes('incohérents'));
});

test('Validates correct BUY parameters and computes R/R', async (t) => {
  t.mock.module('./agent-bus', {
    namedExports: {
      publishHeartbeat: async () => {},
      publishSignal: async () => {},
    },
  });

  const { analyzeExecution } = await import(`./execution-agent.ts?case=${5}`);

  const result = await analyzeExecution({
    pair: 'BTC/USDT',
    action: 'buy',
    entry_price: 50000,
    stop_loss: 49000,
    take_profit: 52000,
    position_size_usd: 1000,
    candles: candles(),
  });

  // R/R = (52000 - 50000) / (50000 - 49000) = 2000 / 1000 = 2.0
  assert.ok(result.reasoning.includes('2.00'));
  assert.equal(result.signal, 'bullish');
  assert.ok(result.score > 0);
});

test('Validates correct SELL parameters and computes R/R', async (t) => {
  t.mock.module('./agent-bus', {
    namedExports: {
      publishHeartbeat: async () => {},
      publishSignal: async () => {},
    },
  });

  const { analyzeExecution } = await import(`./execution-agent.ts?case=${6}`);

  const result = await analyzeExecution({
    pair: 'BTC/USDT',
    action: 'sell',
    entry_price: 50000,
    stop_loss: 51000,
    take_profit: 48000,
    position_size_usd: 1000,
    candles: candles(),
  });

  // R/R = (50000 - 48000) / (51000 - 50000) = 2000 / 1000 = 2.0
  assert.ok(result.reasoning.includes('2.00'));
  assert.equal(result.signal, 'bullish');
  assert.ok(result.score > 0);
});
