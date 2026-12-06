// =============================================================================
// MIDAS — Backtest Stats Tests
// Validates summary statistics, equity curves, drawdown, monthly returns
// =============================================================================

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSummary,
  buildDrawdownCurve,
  buildMonthlyReturns,
  type BacktestMetrics,
} from './backtest-stats';
import type { BacktestTrade } from '@/types/trading';

const defaultMetrics: BacktestMetrics = {
  peakEquity: 10000,
  maxDrawdown: 0,
  maxDrawdownPct: 0,
  initialCapital: 10000,
  maxConsecutiveWins: 0,
  maxConsecutiveLosses: 0,
  totalFees: 0,
};

function createTrade(pnl: number, date: string = '2024-01-01T00:00:00Z'): BacktestTrade {
  return {
    entry_date: date,
    exit_date: date,
    side: 'buy',
    entry_price: 50000,
    exit_price: 50000 + pnl,
    quantity: 1,
    pnl,
    pnl_pct: (pnl / 50000) * 100,
    fees: 50,
    signal_confidence: 0.8,
    exit_reason: 'take_profit',
  };
}

test('buildSummary: empty trades returns zero stats', () => {
  const summary = buildSummary([], defaultMetrics);

  assert.equal(summary.total_trades, 0);
  assert.equal(summary.winning_trades, 0);
  assert.equal(summary.losing_trades, 0);
  assert.equal(summary.win_rate, null);
  assert.equal(summary.total_pnl, 0);
  assert.equal(summary.total_pnl_pct, 0);
  assert.equal(summary.max_drawdown, 0);
  assert.equal(summary.max_drawdown_pct, 0);
  assert.equal(summary.sharpe_ratio, null);
  assert.equal(summary.sortino_ratio, null);
  assert.equal(summary.profit_factor, null);
  assert.equal(summary.avg_win, 0);
  assert.equal(summary.avg_loss, 0);
  assert.equal(summary.best_trade, 0);
  assert.equal(summary.worst_trade, 0);
  assert.equal(summary.avg_holding_time_hours, 0);
  assert.equal(summary.total_fees, 0);
  assert.equal(summary.calmar_ratio, null);
  assert.equal(summary.recovery_factor, null);
});

test('buildSummary: winning + losing = total trades', () => {
  const trades = [
    createTrade(100),  // win
    createTrade(-50),  // loss
    createTrade(200),  // win
    createTrade(-30),  // loss
    createTrade(150),  // win
  ];

  const summary = buildSummary(trades, defaultMetrics);

  assert.equal(summary.total_trades, 5);
  assert.equal(summary.winning_trades, 3);
  assert.equal(summary.losing_trades, 2);
  assert.equal(summary.winning_trades + summary.losing_trades, summary.total_trades);
});

test('buildSummary: win rate in [0, 100]', () => {
  const trades = [
    createTrade(100),
    createTrade(-50),
    createTrade(200),
  ];

  const summary = buildSummary(trades, defaultMetrics);

  assert.ok(summary.win_rate! >= 0);
  assert.ok(summary.win_rate! <= 100);
  // 2 wins / 3 total = 66.67%
  assert.ok(Math.abs(summary.win_rate! - 66.67) < 0.1);
});

test('buildSummary: total PnL equals sum of trade PnLs', () => {
  const trades = [
    createTrade(100),
    createTrade(-50),
    createTrade(200),
    createTrade(-30),
  ];

  const summary = buildSummary(trades, defaultMetrics);

  const expectedPnl = 100 - 50 + 200 - 30;
  assert.equal(summary.total_pnl, expectedPnl);
});

test('buildSummary: profit factor is undefined without losses', () => {
  const trades = [
    createTrade(100),
    createTrade(200),
    createTrade(150),
  ];

  const summary = buildSummary(trades, defaultMetrics);

  // No losses: denominator absent, expose null
  assert.equal(summary.profit_factor, null);
});

test('buildSummary: profit factor calculated correctly with wins and losses', () => {
  const trades = [
    createTrade(100),  // win
    createTrade(-50),  // loss
    createTrade(200),  // win
  ];

  const summary = buildSummary(trades, defaultMetrics);

  // Profit factor = total wins / total losses = 300 / 50 = 6
  assert.equal(summary.profit_factor, 6);
});

test('buildSummary: avg win and avg loss calculated correctly', () => {
  const trades = [
    createTrade(100),  // win
    createTrade(-40),  // loss
    createTrade(200),  // win
    createTrade(-60),  // loss
  ];

  const summary = buildSummary(trades, defaultMetrics);

  // Avg win = (100 + 200) / 2 = 150
  assert.equal(summary.avg_win, 150);
  // Avg loss = (-40 + -60) / 2 = -50 (negative value)
  assert.equal(summary.avg_loss, -50);
});

test('buildSummary: best and worst trades identified', () => {
  const trades = [
    createTrade(100),
    createTrade(-80),  // worst
    createTrade(250),  // best
    createTrade(-30),
    createTrade(150),
  ];

  const summary = buildSummary(trades, defaultMetrics);

  assert.equal(summary.best_trade, 250);
  assert.equal(summary.worst_trade, -80);
});

test('buildSummary: total fees accumulated correctly', () => {
  const trades = [
    { ...createTrade(100), fees: 10 },
    { ...createTrade(-50), fees: 5 },
    { ...createTrade(200), fees: 20 },
  ];

  const metrics: BacktestMetrics = {
    ...defaultMetrics,
    totalFees: 35, // Total fees from all trades
  };

  const summary = buildSummary(trades, metrics);

  assert.equal(summary.total_fees, 35);
});

test('buildSummary: max consecutive wins and losses tracked', () => {
  const metrics: BacktestMetrics = {
    ...defaultMetrics,
    maxConsecutiveWins: 3,
    maxConsecutiveLosses: 5,
  };
  const summary = buildSummary([], metrics);

  assert.equal(summary.max_consecutive_wins, 3);
  assert.equal(summary.max_consecutive_losses, 5);
});

test('buildDrawdownCurve: empty equity curve returns empty array', () => {
  const drawdown = buildDrawdownCurve([]);

  assert.equal(drawdown.length, 0);
});

test('buildDrawdownCurve: no drawdown when equity only increases', () => {
  const equity = [
    { timestamp: 1000, value: 10000 },
    { timestamp: 2000, value: 10500 },
    { timestamp: 3000, value: 11000 },
  ];

  const drawdown = buildDrawdownCurve(equity);

  assert.equal(drawdown.length, 3);
  // All drawdowns should be 0 or very small (floating point)
  for (const point of drawdown) {
    assert.ok(Math.abs(point.value) < 0.01);
  }
});

test('buildDrawdownCurve: drawdown calculated correctly', () => {
  const equity = [
    { timestamp: 1000, value: 10000 },  // peak
    { timestamp: 2000, value: 9500 },   // drawdown 5%
    { timestamp: 3000, value: 9000 },   // drawdown 10% (max)
    { timestamp: 4000, value: 9500 },   // drawdown 5%
    { timestamp: 5000, value: 10500 },  // new peak
  ];

  const drawdown = buildDrawdownCurve(equity);

  assert.equal(drawdown.length, 5);
  assert.equal(drawdown[0]?.value, 0);   // at peak: (10000-10000)/10000*100 = 0%
  assert.equal(drawdown[1]?.value, 5);   // (10000-9500)/10000*100 = 5%
  assert.equal(drawdown[2]?.value, 10);  // (10000-9000)/10000*100 = 10%
  assert.equal(drawdown[3]?.value, 5);   // (10000-9500)/10000*100 = 5%
  assert.equal(drawdown[4]?.value, 0);   // new peak: (10500-10500)/10500*100 = 0%
});

test('buildMonthlyReturns: empty trades returns empty array', () => {
  const returns = buildMonthlyReturns([], 10000);

  assert.equal(returns.length, 0);
});

test('buildMonthlyReturns: groups trades by month correctly', () => {
  const trades = [
    createTrade(100, '2024-01-15T10:00:00Z'),
    createTrade(50, '2024-01-20T10:00:00Z'),
    createTrade(200, '2024-02-10T10:00:00Z'),
    createTrade(-30, '2024-02-15T10:00:00Z'),
  ];

  const returns = buildMonthlyReturns(trades, 10000);

  assert.equal(returns.length, 2);

  // January: 100 + 50 = 150
  const jan = returns.find((r) => r.month === '2024-01');
  assert.ok(jan);
  assert.equal(jan.pnl, 150);

  // February: 200 - 30 = 170
  const feb = returns.find((r) => r.month === '2024-02');
  assert.ok(feb);
  assert.equal(feb.pnl, 170);
});

test('buildMonthlyReturns: counts winning and losing months', () => {
  const trades = [
    createTrade(100, '2024-01-15T10:00:00Z'),   // Jan: +100 (win)
    createTrade(-200, '2024-02-10T10:00:00Z'),  // Feb: -200 (loss)
    createTrade(50, '2024-03-05T10:00:00Z'),    // Mar: +50 (win)
  ];

  const returns = buildMonthlyReturns(trades, 10000);

  const winners = returns.filter((r) => r.pnl > 0);
  const losers = returns.filter((r) => r.pnl < 0);

  assert.equal(winners.length, 2);
  assert.equal(losers.length, 1);
});
