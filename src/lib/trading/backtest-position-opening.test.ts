// =============================================================================
// MIDAS — Backtest Position Tests (Opening)
// Validates position opening mechanics, slippage, capital checks
// =============================================================================

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  openTrade,
  closeTrade,
  type BacktestResearchRiskContext,
  type PositionState,
} from './backtest-position.ts';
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

function netContext(config: BacktestConfig): BacktestResearchRiskContext {
  return {
    model: 'base_quote_research', symbol: config.symbol, risk_per_trade_pct: 1,
    holding_period_ms: 3600000, min_notional: 0,
    costs: { fee_rate: config.fee_rate, commission_per_trade: 1, spread_bps: 0,
      slippage_bps: 0, liquidity_impact_bps: 0, funding_bps_per_period: 0, funding_period_ms: 3600000 },
    execution_constraints: { min_quantity: 1, quantity_step: 1, price_tick: 0.01 },
    units: { base: 'BTC', quote: 'USDT', capital_currency: 'USDT', commission_currency: 'USDT', quantity: 'base', price: 'quote_per_base' },
    provenance: { kind: 'synthetic', costs: 'unit fixture explicit costs', units: 'unit fixture base/quote',
      constraints: 'unit fixture integer lot', slippage: 'unit fixture config.slippage_pct per side' },
  };
}

for (const side of ['buy', 'sell'] as const) {
  test(`NET actual ${side} open/close: 99 units lose 100 including commission, 100 lose 101`, () => {
    const state = createState();
    const cfg = { ...defaultConfig, fee_rate: 0, slippage_pct: 0, stop_loss_pct: 1 };
    openTrade(state, { action: side, confidence: 1, entry_price: 100, stop_loss: side === 'buy' ? 99 : 101,
      take_profit: side === 'buy' ? 104 : 96, reasoning: 'synthetic oracle' }, createCandle(100), cfg, netContext(cfg));
    assert.ok(state.position); assert.equal(state.position.quantity, 99);
    const stop = state.position.stopLoss;
    assert.equal(100 * Math.abs(100 - stop) + 1, 101);
    closeTrade(state, stop, 'stop_loss', createCandle(stop), cfg);
    assert.equal(state.trades.length, 1); assert.equal(state.trades[0].pnl, -100);
    assert.equal(state.trades[0].fees, 1); assert.equal(state.totalFees, 1); assert.equal(state.capital, 9900);
  });
  test(`NET ${side} includes entry/exit slippage and proportional fees in actual stop loss`, () => {
    const state = createState(); const cfg = { ...defaultConfig, stop_loss_pct: 1 };
    const ctx = netContext(cfg);
    openTrade(state, { action: side, confidence: 1, entry_price: 100, stop_loss: side === 'buy' ? 99 : 101,
      take_profit: side === 'buy' ? 104 : 96, reasoning: 'cost fixture' }, createCandle(100), cfg, ctx);
    assert.ok(state.position); const pos = { ...state.position };
    assert.equal(pos.quantity % ctx.execution_constraints.quantity_step, 0);
    assert.ok(pos.quantity * pos.entryPrice + pos.entryFee <= 10000);
    closeTrade(state, pos.stopLoss, 'stop_loss', createCandle(pos.stopLoss), cfg);
    const trade = state.trades[0];
    const expectedExit = pos.stopLoss * (side === 'buy' ? 0.999 : 1.001);
    const expectedFees = pos.quantity * (pos.entryPrice + expectedExit) * cfg.fee_rate + 1;
    assert.equal(trade.exit_price, expectedExit);
    assert.ok(Math.abs(trade.fees - expectedFees) < 1e-10);
    assert.ok(-trade.pnl > 0 && -trade.pnl <= 100);
    assert.ok(Number((-trade.pnl).toFixed(10)) <= 100);
    assert.ok(Math.abs(state.capital - (10000 + trade.pnl)) < 1e-10);
  });
}

test('NET cash reduction rechecks step, minimum quantity and notional', () => {
  const cfg = { ...defaultConfig, fee_rate: 0, slippage_pct: 0, stop_loss_pct: 0.1 };
  const ctx = netContext(cfg); ctx.costs.commission_per_trade = 0.25;
  ctx.execution_constraints = { min_quantity: 0.1, quantity_step: 0.1, price_tick: 0.01 };
  const signal = { action: 'buy' as const, confidence: 1, entry_price: 10, stop_loss: 9.99, take_profit: 11, reasoning: 'cash fixture' };
  const state = createState(); state.capital = 100;
  openTrade(state, signal, createCandle(10), cfg, ctx);
  assert.ok(state.position); assert.equal(state.position.quantity, 9.9);
  assert.ok(state.position.quantity * state.position.entryPrice + state.position.entryFee <= 100);
  for (const invalidMinimum of [{ ...ctx, min_notional: 100 },
    { ...ctx, execution_constraints: { ...ctx.execution_constraints, min_quantity: 10 } }]) {
    const refused = createState(); refused.capital = 100;
    openTrade(refused, signal, createCandle(10), cfg, invalidMinimum);
    assert.equal(refused.position, null); assert.equal(refused.capital, 100); assert.equal(refused.totalFees, 0);
  }
});

test('direct NET opening refuses incomplete, unsupported or mismatched contexts without gross fallback', () => {
  const cfg = { ...defaultConfig, fee_rate: 0, slippage_pct: 0, stop_loss_pct: 1 };
  const ctx = netContext(cfg);
  const invalid = [null, { ...ctx, risk_per_trade_pct: 1.01 }, { ...ctx, costs: { ...ctx.costs, fee_rate: 0.01 } },
    { ...ctx, costs: { ...ctx.costs, spread_bps: 1 } }, { ...ctx, costs: { ...ctx.costs, commission_per_trade: NaN } },
    { ...ctx, units: { ...ctx.units, capital_currency: 'EUR' } }, { ...ctx, provenance: { ...ctx.provenance, costs: 'UNKNOWN' } },
    { ...ctx, execution_constraints: { ...ctx.execution_constraints, quantity_step: 1e-11 } },
    { ...ctx, costs: { ...ctx.costs, commission_per_trade: 100 } }];
  for (const context of invalid) {
    const state = createState();
    openTrade(state, { action: 'buy', confidence: 1, entry_price: 100, stop_loss: 99, take_profit: 104, reasoning: 'refusal' },
      createCandle(100), cfg, context as BacktestResearchRiskContext);
    assert.equal(state.position, null); assert.equal(state.capital, 10000); assert.equal(state.totalFees, 0);
  }
});
