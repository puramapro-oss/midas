// =============================================================================
// MIDAS — Smart Entry Strategy Tests
// Validates fail-closed behavior on empty/insufficient candles
// =============================================================================

import test from 'node:test';
import assert from 'node:assert/strict';
import { SmartEntryStrategy } from './smart-entry';
import type { Candle } from '@/types/trading';
import type { StrategyConfig } from './base-strategy';

const defaultConfig: StrategyConfig = {
  pair: 'BTC/USDT',
  timeframe: '1h',
  risk_per_trade: 0.02,
  allocated_capital: 10000,
};

function createCandle(close: number, timestamp: number = Date.now()): Candle {
  return {
    timestamp,
    open: close,
    high: close * 1.01,
    low: close * 0.99,
    close,
    volume: 100,
  };
}

function generateCandles(count: number): Candle[] {
  return Array.from({ length: count }, (_, i) =>
    createCandle(50000 + i * 10, 1000 + i * 60000)
  );
}

test('smart-entry: empty candles returns hold signal (no throw)', async () => {
  const strategy = new SmartEntryStrategy(defaultConfig);
  const signal = await strategy.analyze([], {});

  assert.equal(signal.action, 'hold');
  assert.ok(signal.confidence >= 0);
  assert.ok(signal.reasoning.length > 0);
});

test('smart-entry: insufficient candles (<50) returns hold signal (no throw)', async () => {
  const strategy = new SmartEntryStrategy(defaultConfig);
  const candles = generateCandles(20); // Less than warmup period
  const signal = await strategy.analyze(candles, {});

  assert.equal(signal.action, 'hold');
  assert.ok(signal.confidence >= 0);
  assert.ok(signal.reasoning.length > 0);
});

test('smart-entry: sufficient candles (>=50) returns valid signal', async () => {
  const strategy = new SmartEntryStrategy(defaultConfig);
  const candles = generateCandles(100);
  const signal = await strategy.analyze(candles, {});

  // Should return buy, sell, or hold
  assert.ok(['buy', 'sell', 'hold'].includes(signal.action));
  assert.ok(signal.confidence >= 0 && signal.confidence <= 1);
  assert.ok(signal.entry_price > 0);
  assert.ok(signal.reasoning.length > 0);

  // If action is buy or sell, stop/take should be valid
  if (signal.action === 'buy' || signal.action === 'sell') {
    assert.ok(signal.stop_loss > 0);
    assert.ok(signal.take_profit > 0);
  }
});

test('smart-entry: signal has required fields', async () => {
  const strategy = new SmartEntryStrategy(defaultConfig);
  const candles = generateCandles(100);
  const signal = await strategy.analyze(candles, {});

  // Verify all required fields exist
  assert.ok('action' in signal);
  assert.ok('confidence' in signal);
  assert.ok('entry_price' in signal);
  assert.ok('stop_loss' in signal);
  assert.ok('take_profit' in signal);
  assert.ok('reasoning' in signal);

  // entry_price should match last candle close
  const lastCandle = candles[candles.length - 1];
  assert.ok(lastCandle);
  assert.equal(signal.entry_price, lastCandle.close);
});

test('smart-entry: deterministic (same candles → same signal)', async () => {
  const strategy = new SmartEntryStrategy(defaultConfig);
  const candles = generateCandles(100);

  const signal1 = await strategy.analyze(candles, {});
  const signal2 = await strategy.analyze(candles, {});
  const signal3 = await strategy.analyze(candles, {});

  assert.equal(signal1.action, signal2.action);
  assert.equal(signal2.action, signal3.action);
  assert.equal(signal1.confidence, signal2.confidence);
  assert.equal(signal1.entry_price, signal2.entry_price);
});
