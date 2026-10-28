import assert from 'node:assert/strict';
import test from 'node:test';

import type { BacktestResult, BacktestTrade } from '@/types/trading-backtest';
import {
  buildStrategyValidationReport,
  serializeStrategyValidationReport,
  type StrategyValidationInput,
  type ValidationRun,
} from './strategy-validation.ts';

const HOUR = 3_600_000;
const START = Date.parse('2026-01-01T00:00:00Z');

function trade(index: number, pnl: number, marketPrice = 100): BacktestTrade {
  return {
    entry_date: new Date(START + index * 24 * HOUR).toISOString(),
    exit_date: new Date(START + (index * 24 + 2) * HOUR).toISOString(),
    side: 'buy', entry_price: marketPrice, exit_price: marketPrice + pnl / 10,
    quantity: 10, pnl, pnl_pct: pnl / 10, fees: 0, signal_confidence: 0.8,
    exit_reason: 'signal_reversal',
  };
}

function result(symbol: string, trades: BacktestTrade[]): BacktestResult {
  const curve = Array.from({ length: 1001 }, (_, index) => ({ timestamp: START + index * HOUR, value: 10_000 }));
  return {
    config: { symbol, timeframe: '1h', strategy: 'fixture', start_date: new Date(START).toISOString(),
      end_date: new Date(START + 1000 * HOUR).toISOString(), initial_capital: 10_000, leverage: 1,
      fee_rate: 0, slippage_pct: 0, take_profit_pct: 5, stop_loss_pct: 2, trailing_stop: false,
      trailing_stop_pct: 0, max_concurrent_positions: 1, use_ai_signals: false, custom_params: {} },
    summary: { total_trades: trades.length, winning_trades: trades.filter(item => item.pnl > 0).length,
      losing_trades: trades.filter(item => item.pnl < 0).length, breakeven_trades: trades.filter(item => item.pnl === 0).length,
      win_rate: null, total_pnl: trades.reduce((sum, item) => sum + item.pnl, 0), total_pnl_pct: 0,
      max_drawdown: 0, max_drawdown_pct: 0, sharpe_ratio: null, sortino_ratio: null, profit_factor: null,
      avg_win: 0, avg_loss: 0, best_trade: 0, worst_trade: 0, avg_holding_time_hours: 2,
      max_consecutive_wins: 0, max_consecutive_losses: 0, total_fees: 0, calmar_ratio: null,
      recovery_factor: null, annualized_return_pct: null,
      metric_basis: { returns: 'portfolio_equity_per_bar', period_ms: HOUR, periods_per_year: 8760,
        sample_count: 1000, risk_free_rate_annual: 0, minimum_acceptable_return_annual: 0,
        annualization: 'sqrt_time_assumes_uncorrelated_returns' }, metric_warnings: [] },
    trades, equity_curve: curve, drawdown_curve: curve.map(point => ({ ...point, value: 0 })), monthly_returns: [],
  };
}

function run(id: string, strategy: string, family: string, market: string,
  split: ValidationRun['split'], pnl: number[], parameter = 10, window = 'w1'): ValidationRun {
  return { run_id: id, strategy_id: strategy, strategy_family: family, market, split, window_id: window,
    parameters: { lookback: parameter }, benchmark_return_pct: 0.5,
    result: result(market, pnl.map((value, index) => trade(index, value, market === 'ETH/USDT' ? 50 : 100))) };
}

function input(): StrategyValidationInput {
  return { schema_version: 1, seed: 20261020, phase: 'validation', created_at: '2026-10-20T18:00:00.000Z', max_runs: 20,
    opportunity_frequency: { min_bars_between_entries: 12, max_entries_per_1000_bars: 50 },
    costs: { fee_rate: 0.001, commission_per_trade: 0.25, spread_bps: 4, slippage_bps: 3, liquidity_impact_bps: 2,
      funding_bps_per_period: 1, funding_period_ms: 8 * HOUR },
    stress_scenarios: [
      { id: 'liquidity-crisis', cost_multiplier: 3, pnl_shock_pct: 25, liquidity_impact_multiplier: 8 },
      { id: 'extreme-gap', cost_multiplier: 5, pnl_shock_pct: 60, liquidity_impact_multiplier: 12 },
    ],
    runs: [
      run('a-is-btc', 'alpha-10', 'alpha', 'BTC/USDT', 'in_sample', [1000, 800, -50]),
      run('a-oos-btc', 'alpha-10', 'alpha', 'BTC/USDT', 'out_of_sample', [60, -80, 20]),
      run('a-oos-eth', 'alpha-10', 'alpha', 'ETH/USDT', 'out_of_sample', [40, -20, 10]),
      run('a-wf-1', 'alpha-10', 'alpha', 'BTC/USDT', 'walk_forward', [30, -10], 10, 'fold-1'),
      run('a-wf-2', 'alpha-10', 'alpha', 'BTC/USDT', 'walk_forward', [-20, 5], 10, 'fold-2'),
      run('a20-oos', 'alpha-20', 'alpha', 'BTC/USDT', 'out_of_sample', [-200, 10], 20),
      run('b-is', 'beta', 'beta', 'BTC/USDT', 'in_sample', [30, 20]),
      run('b-oos', 'beta', 'beta', 'BTC/USDT', 'out_of_sample', [25, 20]),
    ] };
}

test('strategy validation covers multi-market OOS, walk-forward, costs, stress and references', () => {
  const report = buildStrategyValidationReport(input());
  assert.equal(report.separation.real_execution, false);
  assert.equal(report.disclaimer, 'historical_simulation_does_not_guarantee_future_returns');
  assert.equal(report.comparison.length, 3);
  assert.equal(report.walk_forward.find(row => row.strategy_id === 'alpha-10')?.windows, 2);
  assert.equal(report.stress_tests.length, 6);
  assert.ok(report.runs.every(item => item.net_pnl < item.adjusted_trades.reduce((sum, item) => sum + item.gross_pnl, 0)));
  assert.ok(report.runs.every(item => item.adjusted_trades.every(trade => trade.funding_cost > 0)));
  assert.equal(report.assumptions.deterministic_seed, 20261020);
  assert.ok(report.runs.some(item => item.exposure_pct > 0));
  assert.equal(report.correlations['BTC/USDT']?.['BTC/USDT'], 1);
  assert.equal(report.sensitivity.find(item => item.strategy_family === 'alpha')?.variants, 2);
  assert.equal(report.overfitting.find(item => item.strategy_id === 'alpha-10')?.suspected, true);
  assert.equal(report.performance_drift.find(item => item.strategy_id === 'alpha-10')?.deteriorating, true);
  assert.ok(report.journal.every(item => /^[a-f0-9]{64}$/.test(item.input_fingerprint)));
});

test('reports are byte-reproducible and parameter or result changes alter the report id', () => {
  const first = buildStrategyValidationReport(input());
  const second = buildStrategyValidationReport(input());
  assert.equal(first.report_id, second.report_id);
  assert.equal(serializeStrategyValidationReport(first), serializeStrategyValidationReport(second));
  const changed = input();
  changed.runs[0]!.parameters.lookback = 11;
  assert.notEqual(buildStrategyValidationReport(changed).report_id, first.report_id);
  const changedResult = input();
  changedResult.runs[0]!.result.trades[0]!.pnl += 1;
  const resultReport = buildStrategyValidationReport(changedResult);
  assert.notEqual(resultReport.report_id, first.report_id);
  assert.notEqual(resultReport.journal[0]!.input_fingerprint, first.journal[0]!.input_fingerprint);
  const changedSeed = input();
  changedSeed.seed += 1;
  assert.notEqual(buildStrategyValidationReport(changedSeed).report_id, first.report_id);
});

test('validation fails closed on execution phases, pre-costed runs and artificial opportunity density', () => {
  assert.throws(() => buildStrategyValidationReport({ ...input(), phase: 'execution' }), /Real execution is forbidden/);
  const preCosted = input();
  preCosted.runs[0]!.result.config.fee_rate = 0.001;
  assert.throws(() => buildStrategyValidationReport(preCosted), /not a gross, zero-cost simulation/);
  const dense = input();
  dense.opportunity_frequency.max_entries_per_1000_bars = 1;
  assert.throws(() => buildStrategyValidationReport(dense), /exceeds opportunity density/);
  const close = input();
  close.runs[0]!.result.trades[1]!.entry_date = new Date(START + HOUR).toISOString();
  assert.throws(() => buildStrategyValidationReport(close), /violates opportunity frequency/);

  const preCostedTrade = input();
  preCostedTrade.runs[0]!.result.trades[0]!.fees = 1;
  assert.throws(() => buildStrategyValidationReport(preCostedTrade), /contains an invalid trade/);

  const invalidExit = input();
  invalidExit.runs[0]!.result.trades[0]!.exit_date = 'not-a-date';
  assert.throws(() => buildStrategyValidationReport(invalidExit), /contains an invalid trade/);

  const reversedHoldingPeriod = input();
  reversedHoldingPeriod.runs[0]!.result.trades[0]!.exit_date = new Date(START - HOUR).toISOString();
  assert.throws(() => buildStrategyValidationReport(reversedHoldingPeriod), /contains an invalid trade/);
});

test('run caps and malformed extreme scenarios fail closed', () => {
  assert.throws(() => buildStrategyValidationReport({ ...input(), max_runs: 2 }), /run limit/);
  const invalid = input();
  invalid.stress_scenarios[0]!.pnl_shock_pct = 101;
  assert.throws(() => buildStrategyValidationReport(invalid), /Invalid stress scenario/);
});
