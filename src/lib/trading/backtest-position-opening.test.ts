// =============================================================================
// MIDAS — Backtest Position Tests (Opening)
// Validates position opening mechanics, slippage, capital checks
// =============================================================================

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  openTrade,
  type PositionState,
} from './backtest-position';
import type { Candle, BacktestConfig } from '@/types/trading';
import type { StrategySignal } from './strategies/base-strategy';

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

test('openTrade: opens buy position with correct slippage', () => {
  const state = createState();
  const signal: StrategySignal = {
    action: 'buy',
    confidence: 0.8,
    entry_price: 50000,
    stop_loss: 49000,
    take_profit: 52000,
    reasoning: 'test',
  };
  const candle = createCandle(50000);

  openTrade(state, signal, candle, defaultConfig);

  assert.ok(state.position !== null);
  assert.equal(state.position?.side, 'buy');
  // Buy slippage increases entry price
  assert.ok(state.position!.entryPrice > 50000);
  assert.ok(state.capital < 10000); // Fee deducted
  assert.ok(state.totalFees > 0);
});

test('openTrade: opens sell position with correct slippage', () => {
  const state = createState();
  const signal: StrategySignal = {
    action: 'sell',
    confidence: 0.8,
    entry_price: 50000,
    stop_loss: 51000,
    take_profit: 48000,
    reasoning: 'test',
  };
  const candle = createCandle(50000);

  openTrade(state, signal, candle, defaultConfig);

  assert.ok(state.position !== null);
  assert.equal(state.position?.side, 'sell');
  // Sell slippage decreases entry price
  assert.ok(state.position!.entryPrice < 50000);
  assert.ok(state.capital < 10000); // Fee deducted
});

test('openTrade: zero priceDiff is rejected (fail-closed)', () => {
  const state = createState();
  const signal: StrategySignal = {
    action: 'buy',
    confidence: 0.8,
    entry_price: 50000,
    stop_loss: 50000, // Same as entry price
    take_profit: 52000,
    reasoning: 'test',
  };
  const candle = createCandle(50000);

  openTrade(state, signal, candle, { ...defaultConfig, stop_loss_pct: 0 });

  // Should not open position
  assert.equal(state.position, null);
  assert.equal(state.totalFees, 0);
});

test('openTrade: position notional plus entry fee is capped by available capital', () => {
  const state = createState();
  state.capital = 100; // Limited capital

  const signal: StrategySignal = {
    action: 'buy',
    confidence: 0.8,
    entry_price: 50000,
    stop_loss: 49999.9, // Very tight stop loss → huge quantity needed
    take_profit: 52000,
    reasoning: 'test',
  };
  const candle = createCandle(50000);

  openTrade(state, signal, candle, defaultConfig);

  assert.ok(state.position);
  assert.ok(state.position.entryPrice * state.position.quantity + state.position.entryFee <= 100 + 1e-9);
});
