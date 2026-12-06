// =============================================================================
// MIDAS — Backtest Engine Tests
// Validates empty candles, short candles, and internally consistent emptyResult
// =============================================================================

import test from 'node:test';
import assert from 'node:assert/strict';
import { runBacktest } from './backtest-engine';
import type { BacktestConfig, Candle } from '@/types/trading';
import { BaseStrategy, type StrategySignal } from './strategies/base-strategy';

const TEST_STRATEGY_CONFIG = {
  pair: 'BTC/USDT',
  timeframe: '1h',
  risk_per_trade: 1,
  allocated_capital: 10000,
};

class MockStrategy extends BaseStrategy {
  name = 'mock-strategy';
  async analyze(): Promise<StrategySignal> {
    return {
      action: 'hold',
      entry_price: 50000,
      stop_loss: 49000,
      take_profit: 52000,
      confidence: 0.8,
      reasoning: 'mock strategy',
    };
  }
}

const defaultConfig: BacktestConfig = {
  symbol: 'BTC/USDT',
  timeframe: '1h',
  strategy: 'test',
  start_date: '2024-01-01',
  end_date: '2024-02-01',
  initial_capital: 10000,
  leverage: 1,
  fee_rate: 0.001,
  slippage_pct: 0.1,
  take_profit_pct: 4,
  stop_loss_pct: 2,
  trailing_stop: false,
  trailing_stop_pct: 0,
  max_concurrent_positions: 1,
  use_ai_signals: false,
  custom_params: {},
};

function generateCandles(count: number): Candle[] {
  return Array.from({ length: count }, (_, i) => ({
    timestamp: Date.parse('2024-01-01T00:00:00Z') + i * 3600000,
    open: 50000 + i,
    high: 50100 + i,
    low: 49900 + i,
    close: 50050 + i,
    volume: 100,
  }));
}

test('backtest-engine: empty candles are not a valid zero result', async () => {
  await assert.rejects(runBacktest(defaultConfig, [], new MockStrategy(TEST_STRATEGY_CONFIG)), /Insufficient/);
});
test('backtest-engine: short history is rejected', async () => {
  await assert.rejects(runBacktest(defaultConfig, generateCandles(30), new MockStrategy(TEST_STRATEGY_CONFIG)), /Insufficient/);
});

test('backtest-engine: sufficient flat history has internally consistent stats', async () => {
  const strategy = new MockStrategy(TEST_STRATEGY_CONFIG);
  const result = await runBacktest(defaultConfig, generateCandles(100), strategy);

  // Verify all zeros and empty arrays
  assert.equal(result.summary.total_trades, 0);
  assert.equal(result.summary.winning_trades, 0);
  assert.equal(result.summary.losing_trades, 0);
  assert.equal(result.summary.win_rate, null);
  assert.equal(result.summary.total_pnl, 0);
  assert.equal(result.summary.total_pnl_pct, 0);
  assert.equal(result.summary.max_drawdown, 0);
  assert.equal(result.summary.max_drawdown_pct, 0);
  assert.equal(result.summary.sharpe_ratio, null);
  assert.equal(result.summary.sortino_ratio, null);
  assert.equal(result.summary.profit_factor, null);
  assert.equal(result.summary.avg_win, 0);
  assert.equal(result.summary.avg_loss, 0);
  assert.equal(result.summary.best_trade, 0);
  assert.equal(result.summary.worst_trade, 0);
  assert.equal(result.summary.avg_holding_time_hours, 0);
  assert.equal(result.summary.max_consecutive_wins, 0);
  assert.equal(result.summary.max_consecutive_losses, 0);
  assert.equal(result.summary.total_fees, 0);
  assert.equal(result.summary.calmar_ratio, null);
  assert.equal(result.summary.recovery_factor, null);

  // Verify winning_trades + losing_trades = total_trades
  assert.equal(
    result.summary.winning_trades + result.summary.losing_trades,
    result.summary.total_trades
  );
});

test('backtest-engine: sufficient candles with hold strategy produces no trades', async () => {
  const strategy = new MockStrategy(TEST_STRATEGY_CONFIG); // Always returns 'hold'
  const candles = generateCandles(100);
  const result = await runBacktest(defaultConfig, candles, strategy);

  assert.equal(result.summary.total_trades, 0);
  // Equity curve should have points (one per candle after warmup)
  assert.ok(result.equity_curve.length > 0);
  // All equity points should equal initial capital (no trades)
  for (const point of result.equity_curve) {
    assert.equal(point.value, defaultConfig.initial_capital);
  }
});

test('backtest-engine: sufficient candles with buy strategy produces trades', async () => {
  class BuyStrategy extends BaseStrategy {
    name = 'buy-strategy';
    async analyze(): Promise<StrategySignal> {
      return {
        action: 'buy',
        entry_price: 50000,
        stop_loss: 49000,
        take_profit: 52000,
        confidence: 0.8,
        reasoning: 'always buy',
      };
    }
  }

  const strategy = new BuyStrategy(TEST_STRATEGY_CONFIG);
  const candles = generateCandles(100);
  const result = await runBacktest(defaultConfig, candles, strategy);

  // Should have at least one trade
  assert.ok(result.summary.total_trades > 0);
  assert.equal(result.trades.length, result.summary.total_trades);
  // Winning + losing should equal total
  assert.equal(
    result.summary.winning_trades + result.summary.losing_trades,
    result.summary.total_trades
  );
  // Win rate should be in [0, 100]
  assert.ok(result.summary.win_rate! >= 0);
  assert.ok(result.summary.win_rate! <= 100);
});

test('backtest-engine: strategy throwing is caught gracefully', async () => {
  class ThrowingStrategy extends BaseStrategy {
    name = 'throwing-strategy';
    async analyze(): Promise<StrategySignal> {
      throw new Error('Strategy exploded');
    }
  }

  const strategy = new ThrowingStrategy(TEST_STRATEGY_CONFIG);
  const candles = generateCandles(100);

  await assert.rejects(runBacktest(defaultConfig, candles, strategy), /incomplete backtest discarded/);
});
