import test from 'node:test';
import assert from 'node:assert/strict';
import { runBacktest } from './backtest-engine.ts';
import { openTrade, closeTrade, type PositionState } from './backtest-position.ts';
import type { BacktestConfig, Candle } from '@/types/trading';
import type { BaseStrategy, StrategySignal } from './strategies/base-strategy';

const config = { timeframe: '1h', strategy: 'momentum', initial_capital: 10000, fee_rate: 0.001, slippage_pct: 0, trailing_stop: false } as BacktestConfig;
const signal = { action: 'buy', confidence: 0.8, entry_price: 100, stop_loss: 95, take_profit: 120, reasoning: 'test' } as StrategySignal;
const strategy = (analyze: BaseStrategy['analyze'] = async () => ({ ...signal })) => ({ analyze }) as unknown as BaseStrategy;
const bars = (start = 1700000000000, count = 52): Candle[] => Array.from({ length: count }, (_, i) => ({ timestamp: start + i * 3600000, open: 100, high: 101, low: 99, close: 100, volume: 100 }));
const fresh = (): PositionState => ({ capital: 10000, position: null, trades: [], totalFees: 0, consecutiveWins: 0, consecutiveLosses: 0, maxConsecutiveWins: 0, maxConsecutiveLosses: 0 });

test('rejects a prototype property as a timeframe even for empty history', async () => {
  await assert.rejects(runBacktest({ ...config, timeframe: 'constructor' as unknown as BacktestConfig['timeframe'] }, [], strategy()), /configuration/);
});
test('rejects a future closing bar before any strategy runs', async (t) => {
  const candles = bars(); t.mock.method(Date, 'now', () => candles.at(-1)!.timestamp + 3599999);
  let calls = 0;
  await assert.rejects(runBacktest(config, candles, strategy(async () => { calls++; return signal; })), /candles/);
  assert.equal(calls, 0);
});
test('accepts a bar completed exactly at the observation time', async (t) => {
  const candles = bars(); t.mock.method(Date, 'now', () => candles.at(-1)!.timestamp + 3600000);
  assert.equal((await runBacktest(config, candles, strategy())).trades.length, 1);
});
test('rejects a non-positive timestamp', async () => {
  await assert.rejects(runBacktest(config, bars(0), strategy()), /candles/);
});
test('rejects a sparse final bar rather than silently discarding it', async () => {
  const candles = bars(); delete candles[candles.length - 1];
  await assert.rejects(runBacktest(config, candles, strategy()), /candles/);
});
test('rejects an invalid trailing stop when enabled', async () => {
  await assert.rejects(runBacktest({ ...config, trailing_stop: true, trailing_stop_pct: NaN }, bars(), strategy()), /configuration/);
});
test('rejects numeric strings in configured stop percentages', async () => {
  await assert.rejects(runBacktest({ ...config, stop_loss_pct: '3' as unknown as BacktestConfig['stop_loss_pct'] }, bars(), strategy()), /configuration/);
});
test('does not silently accept confidence above one', async () => {
  await assert.rejects(runBacktest(config, bars(), strategy(async () => ({ ...signal, confidence: 2 }))), /incomplete backtest discarded/);
});
test('does not silently accept NaN confidence', async () => {
  await assert.rejects(runBacktest(config, bars(), strategy(async () => ({ ...signal, confidence: NaN }))), /incomplete backtest discarded/);
});
test('rejects unknown strategy actions', async () => {
  await assert.rejects(runBacktest(config, bars(), strategy(async () => ({ ...signal, action: 'unknown' as unknown as StrategySignal['action'] }))), /incomplete backtest discarded/);
});
test('rejects malformed actionable stop and target rather than reporting a completed run', async () => {
  await assert.rejects(runBacktest(config, bars(), strategy(async () => ({ ...signal, stop_loss: NaN }))), /incomplete backtest discarded/);
});
test('a strategy cannot rewrite an already validated candle', async () => {
  const candles = bars();
  await assert.rejects(runBacktest(config, candles, strategy(async (slice: Candle[]) => { slice.at(-1)!.close = 1e9; return signal; })), /incomplete backtest discarded/);
  assert.equal(candles[50].close, 100);
});
test('a caller mutation during analysis cannot change the next fill or configured fee', async () => {
  const candles = bars(); const settings = { ...config };
  const expected = await runBacktest(config, bars(), strategy());
  const actual = await runBacktest(settings, candles, strategy(async () => {
    candles[51].open = 110; settings.fee_rate = 0.1; return signal;
  }));
  assert.deepEqual(actual, expected);
});
test('an invalid closing slippage cannot mutate a position', () => {
  const state = fresh(); const candle = bars()[0]; openTrade(state, signal, candle, config);
  const before = structuredClone(state);
  assert.throws(() => closeTrade(state, 100, 'timeout', candle, { ...config, slippage_pct: -1 }), /closing/);
  assert.deepEqual(state, before);
});
test('a closing price that overflows the arithmetic cannot mutate a position', () => {
  const state = fresh(); const candle = bars()[0]; openTrade(state, signal, candle, config);
  const before = structuredClone(state);
  assert.throws(() => closeTrade(state, Number.MAX_VALUE, 'timeout', candle, config), /closing/);
  assert.deepEqual(state, before);
});
test('a close cannot precede the opening', () => {
  const state = fresh(); const candle = bars()[0]; openTrade(state, signal, candle, config);
  const before = structuredClone(state);
  assert.throws(() => closeTrade(state, 100, 'timeout', { ...candle, timestamp: candle.timestamp - 1 }, config), /closing/);
  assert.deepEqual(state, before);
});
