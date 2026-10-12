// =============================================================================
// MIDAS — Backtest Position Tests (Closing)
// Validates position closing mechanics, trailing stops, PnL, equity calculations
// =============================================================================

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  checkPositionClose,
  closeTrade,
  calculateEquity,
  type ActivePosition,
  type PositionState,
} from './backtest-position';
import type { Candle, BacktestConfig } from '@/types/trading';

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

function createState(): PositionState {
  return {
    capital: 10000,
    position: null,
    trades: [],
    totalFees: 0,
    consecutiveWins: 0,
    consecutiveLosses: 0,
    maxConsecutiveWins: 0,
    maxConsecutiveLosses: 0,
  };
}

function createCandle(close: number, high?: number, low?: number): Candle {
  return {
    timestamp: Date.now(),
    open: close,
    high: high ?? close,
    low: low ?? close,
    close,
    volume: 100,
  };
}

test('checkPositionClose: buy position hits stop loss', () => {
  const position: ActivePosition = {
    side: 'buy',
    entryPrice: 50000,
    quantity: 0.1,
    stopLoss: 49000,
    takeProfit: 52000,
    trailingStopHighest: 50000,
    trailingStopLowest: 50000,
    entryFee: 0,
    entryDate: new Date().toISOString(),
    confidence: 0.8,
  };

  const candle = createCandle(48500, 49500, 48000);

  const result = checkPositionClose(position, candle, defaultConfig);

  assert.ok(result !== null);
  assert.equal(result!.exitPrice, 48500);
  assert.equal(result!.reason, 'stop_loss');
});

test('checkPositionClose: buy position hits take profit', () => {
  const position: ActivePosition = {
    side: 'buy',
    entryPrice: 50000,
    quantity: 0.1,
    stopLoss: 49000,
    takeProfit: 52000,
    trailingStopHighest: 50000,
    trailingStopLowest: 50000,
    entryFee: 0,
    entryDate: new Date().toISOString(),
    confidence: 0.8,
  };

  const candle = createCandle(52500, 53000, 51500);

  const result = checkPositionClose(position, candle, defaultConfig);

  assert.ok(result !== null);
  assert.equal(result!.exitPrice, 52000);
  assert.equal(result!.reason, 'take_profit');
});

test('checkPositionClose: buy position with trailing stop (above entry)', () => {
  const config: BacktestConfig = {
    ...defaultConfig,
    trailing_stop: true,
    trailing_stop_pct: 2,
  };

  const position: ActivePosition = {
    side: 'buy',
    entryPrice: 50000,
    quantity: 0.1,
    stopLoss: 49000,
    takeProfit: 55000,
    trailingStopHighest: 52000, // Price went significantly up
    trailingStopLowest: 50000,
    entryFee: 0,
    entryDate: new Date().toISOString(),
    confidence: 0.8,
  };

  // Candle low touches trailing stop level: 52000 * 0.98 = 50960
  const candle = createCandle(51000, 51500, 50960);

  const result = checkPositionClose(position, candle, config);

  assert.ok(result !== null);
  assert.equal(result!.reason, 'trailing_stop');
  // Trailing stop level = 52000 * (1 - 0.02) = 50960
  assert.equal(result!.exitPrice, 52000 * 0.98);
});

test('checkPositionClose: sell position hits stop loss', () => {
  const position: ActivePosition = {
    side: 'sell',
    entryPrice: 50000,
    quantity: 0.1,
    stopLoss: 51000,
    takeProfit: 48000,
    trailingStopHighest: 50000,
    trailingStopLowest: 50000,
    entryFee: 0,
    entryDate: new Date().toISOString(),
    confidence: 0.8,
  };

  const candle = createCandle(51500, 52000, 51000);

  const result = checkPositionClose(position, candle, defaultConfig);

  assert.ok(result !== null);
  assert.equal(result!.exitPrice, 51500);
  assert.equal(result!.reason, 'stop_loss');
});

test('checkPositionClose: sell position hits take profit', () => {
  const position: ActivePosition = {
    side: 'sell',
    entryPrice: 50000,
    quantity: 0.1,
    stopLoss: 51000,
    takeProfit: 48000,
    trailingStopHighest: 50000,
    trailingStopLowest: 50000,
    entryFee: 0,
    entryDate: new Date().toISOString(),
    confidence: 0.8,
  };

  const candle = createCandle(47500, 48500, 47000);

  const result = checkPositionClose(position, candle, defaultConfig);

  assert.ok(result !== null);
  assert.equal(result!.exitPrice, 48000);
  assert.equal(result!.reason, 'take_profit');
});

test('closeTrade: winning trade increments consecutiveWins', () => {
  const state = createState();

  // Open position first
  state.position = {
    side: 'buy',
    entryPrice: 50000,
    quantity: 0.1,
    stopLoss: 49000,
    takeProfit: 52000,
    trailingStopHighest: 50000,
    trailingStopLowest: 50000,
    entryFee: 0,
    entryDate: new Date().toISOString(),
    confidence: 0.8,
  };

  const candle = createCandle(52000);
  closeTrade(state, 52000, 'take_profit', candle, defaultConfig);

  assert.equal(state.position, null);
  assert.equal(state.consecutiveWins, 1);
  assert.equal(state.consecutiveLosses, 0);
  assert.equal(state.maxConsecutiveWins, 1);
  assert.equal(state.trades.length, 1);
  assert.ok(state.trades[0]!.pnl > 0);
});

test('closeTrade: losing trade increments consecutiveLosses', () => {
  const state = createState();

  state.position = {
    side: 'buy',
    entryPrice: 50000,
    quantity: 0.1,
    stopLoss: 49000,
    takeProfit: 52000,
    trailingStopHighest: 50000,
    trailingStopLowest: 50000,
    entryFee: 0,
    entryDate: new Date().toISOString(),
    confidence: 0.8,
  };

  const candle = createCandle(49000);
  closeTrade(state, 49000, 'stop_loss', candle, defaultConfig);

  assert.equal(state.position, null);
  assert.equal(state.consecutiveWins, 0);
  assert.equal(state.consecutiveLosses, 1);
  assert.equal(state.maxConsecutiveLosses, 1);
  assert.equal(state.trades.length, 1);
  assert.ok(state.trades[0]!.pnl < 0);
});

test('closeTrade: consecutive wins tracked correctly', () => {
  const state = createState();

  // Win 1
  state.position = {
    side: 'buy',
    entryPrice: 50000,
    quantity: 0.1,
    stopLoss: 49000,
    takeProfit: 52000,
    trailingStopHighest: 50000,
    trailingStopLowest: 50000,
    entryFee: 0,
    entryDate: new Date().toISOString(),
    confidence: 0.8,
  };
  closeTrade(state, 52000, 'take_profit', createCandle(52000), defaultConfig);

  assert.equal(state.consecutiveWins, 1);
  assert.equal(state.maxConsecutiveWins, 1);

  // Win 2
  state.position = {
    side: 'buy',
    entryPrice: 50000,
    quantity: 0.1,
    stopLoss: 49000,
    takeProfit: 52000,
    trailingStopHighest: 50000,
    trailingStopLowest: 50000,
    entryFee: 0,
    entryDate: new Date().toISOString(),
    confidence: 0.8,
  };
  closeTrade(state, 52000, 'take_profit', createCandle(52000), defaultConfig);

  assert.equal(state.consecutiveWins, 2);
  assert.equal(state.maxConsecutiveWins, 2);

  // Loss resets consecutive wins
  state.position = {
    side: 'buy',
    entryPrice: 50000,
    quantity: 0.1,
    stopLoss: 49000,
    takeProfit: 52000,
    trailingStopHighest: 50000,
    trailingStopLowest: 50000,
    entryFee: 0,
    entryDate: new Date().toISOString(),
    confidence: 0.8,
  };
  closeTrade(state, 49000, 'stop_loss', createCandle(49000), defaultConfig);

  assert.equal(state.consecutiveWins, 0);
  assert.equal(state.consecutiveLosses, 1);
  assert.equal(state.maxConsecutiveWins, 2); // Max preserved
});

test('calculateEquity: no position returns capital', () => {
  const state = createState();
  const candle = createCandle(50000);

  const equity = calculateEquity(state, candle);

  assert.equal(equity, state.capital);
});

test('calculateEquity: buy position with profit increases equity', () => {
  const state = createState();
  state.position = {
    side: 'buy',
    entryPrice: 50000,
    quantity: 0.1,
    stopLoss: 49000,
    takeProfit: 52000,
    trailingStopHighest: 50000,
    trailingStopLowest: 50000,
    entryFee: 0,
    entryDate: new Date().toISOString(),
    confidence: 0.8,
  };

  const candle = createCandle(51000); // Price went up

  const equity = calculateEquity(state, candle);

  // Unrealized PnL = (51000 - 50000) * 0.1 = 100
  assert.equal(equity, state.capital + 100);
});

test('calculateEquity: sell position with profit increases equity', () => {
  const state = createState();
  state.position = {
    side: 'sell',
    entryPrice: 50000,
    quantity: 0.1,
    stopLoss: 51000,
    takeProfit: 48000,
    trailingStopHighest: 50000,
    trailingStopLowest: 50000,
    entryFee: 0,
    entryDate: new Date().toISOString(),
    confidence: 0.8,
  };

  const candle = createCandle(49000); // Price went down

  const equity = calculateEquity(state, candle);

  // Unrealized PnL = (50000 - 49000) * 0.1 = 100
  assert.equal(equity, state.capital + 100);
});

test('closeTrade: null position is handled gracefully', () => {
  const state = createState();
  const candle = createCandle(50000);

  // Should not throw
  closeTrade(state, 50000, 'timeout', candle, defaultConfig);

  assert.equal(state.trades.length, 0);
});
