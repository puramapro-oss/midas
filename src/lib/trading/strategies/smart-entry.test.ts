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

// Test-only indicator seams keep every non-Trend factor neutral. The real public
// analyze/evaluateConfluence/Trend path and its weights/thresholds are unchanged.
class IsolatedTrendStrategy extends SmartEntryStrategy {
  protected override calculateEMA(): number[] { return [100]; }
  protected override calculateRSI(): number { return 50; }
  protected override calculateBollingerBands() { return { upper: 110, middle: 100, lower: 90 }; }
  protected override findSwingHigh(): number { return 120; }
  protected override findSwingLow(): number { return 80; }
}

function trendCandles(highStep: (index: number) => number, lowStep = highStep, count = 60): Candle[] {
  return Array.from({ length: count }, (_, i) => ({
    timestamp: 1_700_000_000_000 + i * 60_000,
    open: 100, close: 100, high: 110 + highStep(i) * 0.01,
    low: 90 + lowStep(i) * 0.01, volume: 100,
  }));
}

const equal = () => 0;
const rising = (i: number) => i;
const falling = (i: number) => -i;
const risingWithTies = (i: number) => Math.floor(i / 4);
const fallingWithTies = (i: number) => -Math.floor(i / 4);
const balancedWithTies = (i: number) => i >= 51 && i <= 57 ? 1 : 0;

for (const { name, candles, score, bullish, bearish } of [
  { name: 'flat swings are neutral', candles: trendCandles(equal), score: 0, bullish: 0, bearish: 0 },
  { name: 'strict higher swings stay bullish', candles: trendCandles(rising), score: 6, bullish: 1, bearish: 0 },
  { name: 'strict lower swings stay bearish', candles: trendCandles(falling), score: -6, bullish: 0, bearish: 1 },
  { name: 'ties do not reverse higher swings', candles: trendCandles(risingWithTies), score: 6, bullish: 1, bearish: 0 },
  { name: 'ties preserve lower swings', candles: trendCandles(fallingWithTies), score: -6, bullish: 0, bearish: 1 },
  { name: 'equal highs do not cancel higher lows', candles: trendCandles(equal, rising), score: 6, bullish: 1, bearish: 0 },
  { name: 'equal lows do not cancel lower highs', candles: trendCandles(falling, equal), score: -6, bullish: 0, bearish: 1 },
  { name: 'balanced swings and ties stay neutral', candles: trendCandles(balancedWithTies), score: 0, bullish: 0, bearish: 0 },
  { name: '19 candles retain the Trend history guard', candles: trendCandles(rising, rising, 19), score: 0, bullish: 0, bearish: 0 },
  { name: '20 candles enable Trend comparisons', candles: trendCandles(rising, rising, 20), score: 6, bullish: 1, bearish: 0 },
]) {
  test(`smart-entry: isolated Trend ${name}`, async () => {
    const signal = await new IsolatedTrendStrategy(defaultConfig).analyze(candles, {});
    assert.equal(signal.action, 'hold'); // Trend alone must never authorize an entry.
    assert.equal(signal.entry_price, 100);
    assert.equal(signal.stop_loss, 0);
    assert.equal(signal.take_profit, 0);
    assert.ok(signal.reasoning.includes(`Score: ${score}/100`), signal.reasoning);
    assert.ok(signal.reasoning.includes(`Bullish: ${bullish}, Bearish: ${bearish}, Neutral: ${7 - bullish - bearish}.`), signal.reasoning);
  });
}
