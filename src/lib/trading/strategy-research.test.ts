import assert from 'node:assert/strict';
import test from 'node:test';

import { buildStrategyValidationReport, calculateCostAdjustedPnl } from './strategy-validation.ts';
import {
  arbitrateSignals, buildChronologicalResearchStudy, buildSignalCandidates,
  calculateResearchPositionSize, computeResearchIndicators, evaluateMarketFilter,
  resolveResearchExit, selectDiversifiedSignals,
} from './strategy-research.ts';
import { HOUR, START, conservative, market, config, netSizingFixture, netStopRun, netStopWitness, netTickSizingCase }
  from './strategy-research-test-fixtures.ts';
import { selectWalkForwardParameter } from './strategy-research-validation.ts';

test('indicators, filters, arbitration and sizing are finite and bounded', () => {
  const candles = market('BTC/USDT', 0).candles.slice(0, 80);
  const indicators = computeResearchIndicators(candles, conservative, 20);
  assert.ok(Object.values(indicators).every(Number.isFinite));
  assert.equal(evaluateMarketFilter(indicators, 3, config().market_filter).accepted, true);
  assert.deepEqual(evaluateMarketFilter(indicators, 99, config().market_filter).reasons, ['spread_too_wide']);
  assert.deepEqual(evaluateMarketFilter({ ...indicators, average_quote_volume: 1 }, 3, config().market_filter).reasons,
    ['insufficient_liquidity']);
  assert.deepEqual(evaluateMarketFilter({ ...indicators, volatility_pct: 99 }, 3, config().market_filter).reasons,
    ['volatility_too_high']);

  const buy = arbitrateSignals([
    { source: 'trend', direction: 'buy', confidence: 0.8, weight: 0.7 },
    { source: 'mean_reversion', direction: 'sell', confidence: 0.2, weight: 0.3 },
  ], 0.2);
  assert.equal(buy.direction, 'buy');
  assert.ok(buy.confidence >= 0.2 && buy.confidence <= 1);
  assert.equal(arbitrateSignals([
    { source: 'trend', direction: 'buy', confidence: 0.5, weight: 1 },
    { source: 'mean_reversion', direction: 'sell', confidence: 0.5, weight: 1 },
  ], 0.2).direction, 'hold');

  const context = { costs: config().costs, direction: 'buy' as const, holding_period_ms: HOUR, stop_reference_price: 100 };
  const quantity = calculateResearchPositionSize(10_000, 100, 2, config().sizing, 2,
    market('BTC/USDT', 0).execution_constraints, context);
  assert.ok(quantity > 0);
  assert.ok(quantity * 100 <= 1_500 + 1e-8, 'portfolio gross exposure is divided across simultaneous markets');
  const stepped = calculateResearchPositionSize(10_000, 100, 2, config().sizing, 2,
    { min_quantity: 0.01, quantity_step: 0.01, price_tick: 0.01 }, context);
  assert.ok(stepped > 0);
  assert.ok(Math.abs(stepped / 0.01 - Math.round(stepped / 0.01)) < 1e-9);
});

test('net sizing rejects the 1.01 percent oracle and keeps the downstream cost convention', () => {
  const { sizing, constraints, costs, context } = netSizingFixture();
  const quantity = calculateResearchPositionSize(10_000, 100, 1, sizing, 1, constraints, context);
  assert.equal(quantity, 99);
  assert.equal(calculateResearchPositionSize(10_000, 100, 1, { ...sizing, risk_per_trade_pct: 2 }, 1,
    constraints, context), 99, 'configured gross risk cannot relax the one percent net ceiling');
  assert.equal(calculateResearchPositionSize(10_000, 100, 1, { ...sizing, risk_per_trade_pct: 0.5 }, 1,
    constraints, context), 49, 'a stricter configured risk remains binding');

  const run = netStopRun(quantity);
  assert.equal(calculateCostAdjustedPnl(run, costs), -100);
  assert.equal(calculateCostAdjustedPnl({ ...run, result: { ...run.result,
    trades: [{ ...run.result.trades[0]!, quantity: 100, pnl: -100 }] } }, costs), -101,
  'positive control reproduces the original gross sizing defect');

  for (const direction of ['buy', 'sell'] as const) {
    for (const priceTick of [0.01, 0.25]) {
      const { open, entryPrice, exitPrice, expensiveCosts, qty } = netTickSizingCase(direction, priceTick);
      assert.ok(qty > 0);
      assert.ok(Math.abs(qty / 0.1 - Math.round(qty / 0.1)) < 1e-9);
      const pnl = Number(((direction === 'buy' ? exitPrice - entryPrice : entryPrice - exitPrice) * qty).toFixed(10));
      const stopRun = { ...run, result: { ...run.result, trades: [{ ...run.result.trades[0]!,
        side: direction, entry_price: entryPrice, exit_price: exitPrice, quantity: qty, pnl,
        exit_date: new Date(START + 2 * HOUR).toISOString() }] } };
      assert.ok(calculateCostAdjustedPnl(stopRun, expensiveCosts) >= -100,
        `${direction}/${priceTick}: rounded stop plus all explicit costs must fit the net budget`);
      const longer = calculateResearchPositionSize(10_000, entryPrice, 1, sizing, 1,
        { ...constraints, quantity_step: 0.1, min_quantity: 0.1, price_tick: priceTick },
        { costs: expensiveCosts, direction, holding_period_ms: 24 * HOUR, stop_reference_price: open });
      assert.ok(longer > 0 && longer <= qty, 'longer funding duration never increases size');
    }
  }
});

test('net sizing refuses unknown costs, invalid units, exhausted budgets and impossible lots', () => {
  const { sizing, constraints, context: oracleContext } = netSizingFixture();
  const context = { ...oracleContext, costs: config().costs };
  assert.equal(calculateResearchPositionSize(10_000, 100, 1, sizing, 1, constraints), 0);
  assert.equal(calculateResearchPositionSize(10_000, 100, 1, sizing, 1, undefined, context), 0);
  for (const key of ['fee_rate', 'commission_per_trade', 'spread_bps', 'slippage_bps',
    'liquidity_impact_bps', 'funding_bps_per_period', 'funding_period_ms'] as const) {
    for (const invalid of [Number.NaN, Number.POSITIVE_INFINITY, -1]) {
      assert.equal(calculateResearchPositionSize(10_000, 100, 1, sizing, 1, constraints,
        { ...context, costs: { ...context.costs, [key]: invalid } }), 0, `${key}/${invalid}`);
    }
  }
  assert.equal(calculateResearchPositionSize(10_000, 100, 1, sizing, 1, constraints,
    { ...context, costs: { ...context.costs, commission_per_trade: 100 } }), 0);
  for (const key of ['min_quantity', 'quantity_step', 'price_tick'] as const) {
    for (const invalid of [0, -1, Number.NaN]) {
      assert.equal(calculateResearchPositionSize(10_000, 100, 1, sizing, 1,
        { ...constraints, [key]: invalid }, context), 0);
    }
  }
  assert.equal(calculateResearchPositionSize(10_000, 100, 1, sizing, 1,
    { ...constraints, quantity_step: 1e-11 }, context), 0, 'unsupported precision is refused');
  assert.equal(calculateResearchPositionSize(10_000, 100, 1, sizing, 1,
    { ...constraints, min_quantity: 1000 }, context), 0);
  assert.equal(calculateResearchPositionSize(10_000, 100, 1, sizing, 0, constraints, context), 0);
  assert.equal(calculateResearchPositionSize(10_000, 100, 1, sizing, 1, constraints,
    { ...context, holding_period_ms: 0 }), 0);
  assert.equal(calculateResearchPositionSize(10_000, 100, 1, sizing, 1, constraints,
    { ...context, stop_reference_price: 0.5 }), 0, 'nonpositive long stop is refused');
  const capped = calculateResearchPositionSize(10_000, 100, 1,
    { ...sizing, max_gross_exposure_pct: 10, max_market_allocation_pct: 8 }, 2, constraints, context);
  assert.equal(capped, 5, 'portfolio and market caps still apply independently of the risk budget');
});

test('indicator readiness covers every bounded window before accepting history', () => {
  const candles = market('BTC/USDT', 6.77, 0).candles.slice(0, 120);
  const cases = [
    { parameters: conservative, volume: 20, required: 36 },
    { parameters: { ...conservative, fast_period: 8 }, volume: 20, required: 31 },
    { parameters: { ...conservative, rsi_period: 40 }, volume: 20, required: 41 },
    { parameters: { ...conservative, atr_period: 41 }, volume: 20, required: 42 },
    { parameters: { ...conservative, zscore_period: 43 }, volume: 20, required: 43 },
    { parameters: conservative, volume: 44, required: 44 },
  ];
  for (const { parameters, volume, required } of cases) {
    assert.throws(() => computeResearchIndicators(candles.slice(-(required - 1)), parameters, volume),
      /Insufficient completed history/);
    assert.deepEqual(computeResearchIndicators(candles.slice(-required), parameters, volume),
      computeResearchIndicators(candles, parameters, volume));
  }
  assert.throws(() => computeResearchIndicators(candles.slice(-30), conservative, 20),
    /Insufficient completed history/);
});

test('complete warmup makes decisions stable on the startup sensitivity witness', () => {
  const candles = market('BTC/USDT', 6.77, 0).candles.slice(0, 120);
  const decision = (history: typeof candles) => arbitrateSignals(
    buildSignalCandidates(computeResearchIndicators(history, conservative, 20), conservative), 0.2);
  assert.equal(decision(candles).direction, 'hold');
  assert.deepEqual(decision(candles.slice(-36)), decision(candles));

  const study = buildChronologicalResearchStudy([market('BTC/USDT', 0), market('ETH/USDT', 1.1)],
    { ...config(), parameters: [conservative] });
  assert.ok(study.chronology.length > 0);
  assert.ok(study.chronology.every(item => item.source_max_timestamp >= START + 35 * HOUR));
});

test('diversification keeps the strongest correlated signal and admits a decorrelated market', () => {
  const signal = { direction: 'buy' as const, confidence: 0.9, score: 0.9, sources: ['trend' as const], reason: 'test' };
  const decision = selectDiversifiedSignals([
    { market: 'BTC', signal, returns: [1, 2, 3, 4].map(value => value / 100) },
    { market: 'ETH', signal: { ...signal, confidence: 0.8 }, returns: [1, 2, 3, 4].map(value => value / 200) },
    { market: 'GOLD', signal: { ...signal, confidence: 0.7 }, returns: [-1, 1, -1, 1].map(value => value / 100) },
  ], { correlation_lookback: 4, max_absolute_correlation: 0.8, max_simultaneous_markets: 2, minimum_consensus: 0.2 });
  assert.deepEqual(decision.accepted.map(item => item.market), ['BTC', 'GOLD']);
  assert.deepEqual(decision.rejected, [{ market: 'ETH', reason: 'correlation_cap' }]);
});

test('diversification fails closed without usable correlation evidence', () => {
  const signal = { direction: 'buy' as const, confidence: 0.9, score: 0.9, sources: ['trend' as const], reason: 'test' };
  const diversification = { correlation_lookback: 4, max_absolute_correlation: 0.8,
    max_simultaneous_markets: 3, minimum_consensus: 0.2 };
  const decision = selectDiversifiedSignals([
    { market: 'SHORT', signal, returns: [0.01, 0.02] },
    { market: 'INVALID', signal: { ...signal, confidence: 0.8 }, returns: [0.01, Number.NaN, 0.03, 0.04] },
  ], diversification);
  assert.deepEqual(decision.accepted, []);
  assert.deepEqual(decision.rejected, [
    { market: 'SHORT', reason: 'insufficient_correlation_history' },
    { market: 'INVALID', reason: 'invalid_correlation_history' },
  ]);

  const constant = selectDiversifiedSignals([
    { market: 'FIRST', signal, returns: [0.01, 0.01, 0.01, 0.01] },
    { market: 'SECOND', signal: { ...signal, confidence: 0.8 }, returns: [0.02, 0.02, 0.02, 0.02] },
  ], diversification);
  assert.deepEqual(constant.accepted.map(item => item.market), ['FIRST']);
  assert.deepEqual(constant.rejected, [{ market: 'SECOND', reason: 'indeterminate_correlation' }]);
});

test('ATR stops and profit targets resolve conservatively without future candles', () => {
  const sizing = config().sizing;
  const bothTouched = { timestamp: START, open: 100, high: 107, low: 95, close: 104, volume: 1_000 };
  assert.deepEqual(resolveResearchExit(bothTouched, 'buy', 2, sizing), { exit_price: 96, exit_reason: 'stop_loss' });
  assert.deepEqual(resolveResearchExit({ ...bothTouched, low: 97 }, 'buy', 2, sizing),
    { exit_price: 106, exit_reason: 'take_profit' });
  assert.deepEqual(resolveResearchExit({ ...bothTouched, high: 103, low: 99, close: 101 }, 'buy', 2, sizing),
    { exit_price: 101, exit_reason: 'timeout' });
  assert.deepEqual(resolveResearchExit({ ...bothTouched, high: 105, low: 93 }, 'sell', 2, sizing),
    { exit_price: 104, exit_reason: 'stop_loss' });
  assert.deepEqual(resolveResearchExit({ ...bothTouched, high: 103, low: 93 }, 'sell', 2, sizing),
    { exit_price: 94, exit_reason: 'take_profit' });
});

test('chronological multi-market study produces embargoed OOS, walk-forward, baselines, costs and stress evidence', () => {
  const study = buildChronologicalResearchStudy([market('BTC/USDT', 0), market('ETH/USDT', 1.1), market('XAU/USD', 2.4, -1)], config());
  assert.ok(study.chronology.length > 0);
  assert.ok(study.chronology.every(item => item.future_observations_used === false &&
    item.source_max_timestamp < item.executed_at && item.signal_at <= item.executed_at && item.executed_at < item.exited_at));
  assert.equal(study.walk_forward_selections.length, 2);
  assert.ok(study.walk_forward_selections.every(window => window.training_end <= window.embargo_start &&
    window.embargo_end <= window.test_start && window.test_start < window.test_end &&
    window.test_end <= study.final_selection.final_test_start &&
    Number.isFinite(window.training_gross_pnl) && Number.isFinite(window.training_net_pnl) &&
    window.training_net_pnl <= window.training_gross_pnl));
  assert.ok(study.validation_input.runs.some(run => run.split === 'in_sample'));
  assert.ok(study.validation_input.runs.some(run => run.split === 'out_of_sample'));
  assert.ok(study.validation_input.runs.some(run => run.split === 'walk_forward'));
  assert.ok(study.validation_input.runs.filter(run => run.split === 'out_of_sample')
    .every(run => run.strategy_id === study.final_selection.parameter_id));
  assert.ok(study.validation_input.runs.every(run => Number.isFinite(run.benchmark_return_pct)));
  assert.ok(study.validation_input.runs.flatMap(run => run.result.trades)
    .every(trade => ['stop_loss', 'take_profit', 'timeout'].includes(trade.exit_reason)));
  assert.ok(study.validation_input.runs.filter(run => run.market === 'XAU/USD').flatMap(run => run.result.trades)
    .some(trade => trade.side === 'sell'), 'the bearish fixture exercises short signals');
  assert.ok(study.baselines.every(row => row.cash_return_pct === 0 && Number.isFinite(row.buy_and_hold_return_pct)));
  assert.deepEqual(study.robustness, {
    markets: 3,
    parameter_variants: 2,
    walk_forward_windows: 2,
    suspected_overfit_strategy_ids: study.robustness.suspected_overfit_strategy_ids,
    unstable_strategy_families: study.robustness.unstable_strategy_families,
    oos_strategies_beating_buy_and_hold: study.robustness.oos_strategies_beating_buy_and_hold,
    verdict: study.robustness.suspected_overfit_strategy_ids.length || study.robustness.unstable_strategy_families.length ? 'caution' : 'pass',
  });

  const report = buildStrategyValidationReport(study.validation_input);
  assert.equal(report.comparison.length, 1);
  assert.ok(report.comparison.every(row => row.markets === 3));
  assert.ok(report.walk_forward.some(row => row.windows > 0));
  assert.equal(report.stress_tests.length, 1);
  assert.ok(report.runs.every(run => run.adjusted_trades.every(trade => trade.net_pnl < trade.gross_pnl)));
  assert.equal(report.overfitting.length, 2);
  assert.equal(report.correlations['BTC/USDT']?.['BTC/USDT'], 1);
});

test('consumer stop losses exercise the net budget for longs and shorts in every chronological split', () => {
  const { markets, base, witnessConfig } = netStopWitness();
  const study = buildChronologicalResearchStudy(markets, witnessConfig);
  const report = buildStrategyValidationReport(study.validation_input);
  const budget = base.initial_capital * Math.min(base.sizing.risk_per_trade_pct, 1) / 100;
  for (const split of ['in_sample', 'walk_forward', 'out_of_sample'] as const) {
    for (const side of ['buy', 'sell'] as const) {
      const trades = report.runs.filter(run => run.split === split)
        .flatMap(run => run.adjusted_trades).filter(trade => trade.side === side);
      assert.ok(trades.length > 0, `${split}/${side}: consumer integration must exercise actual modeled stop losses`);
      assert.ok(trades.every(trade => trade.exit_reason === 'stop_loss'), `${split}/${side}: every witness crosses its stop`);
      assert.ok(trades.every(trade => -Number(trade.net_pnl.toFixed(10)) <= budget),
        `${split}/${side}: rounded stop losses plus all configured costs must fit the net budget`);
      assert.ok(trades.some(trade => -Number(trade.net_pnl.toFixed(10)) > budget * 0.99),
        `${split}/${side}: the risk budget must bind rather than hide behind an allocation cap`);
    }
  }
});

test('walk-forward ranks training candidates after configured execution costs', () => {
  assert.equal(selectWalkForwardParameter([
    { parameter_id: 'gross-winner', gross_pnl: 120, net_pnl: -30 },
    { parameter_id: 'net-winner', gross_pnl: 90, net_pnl: 60 },
  ]), 'net-winner');
  assert.throws(() => selectWalkForwardParameter([]), /Invalid walk-forward training scores/);

  const markets = [market('BTC/USDT', 0), market('ETH/USDT', 1.1)];
  const expensive = { ...config(), costs: { ...config().costs, commission_per_trade: 40 } };
  const combined = buildChronologicalResearchStudy(markets, expensive);
  const isolated = expensive.parameters.map(parameters => buildChronologicalResearchStudy(markets,
    { ...expensive, parameters: [parameters] }));
  for (const selected of combined.walk_forward_selections) {
    const candidates = isolated.map(study => study.walk_forward_selections
      .find(window => window.window_id === selected.window_id)!);
    const expected = [...candidates].sort((left, right) => right.training_net_pnl - left.training_net_pnl ||
      left.selected_parameter_id.localeCompare(right.selected_parameter_id))[0]!;
    assert.equal(selected.selected_parameter_id, expected.selected_parameter_id);
    assert.equal(selected.training_net_pnl, expected.training_net_pnl);
  }
});

test('future candle changes cannot alter completed earlier trades', () => {
  const markets = [market('BTC/USDT', 0), market('ETH/USDT', 1.1)];
  const original = buildChronologicalResearchStudy(markets, config());
  const changed = markets.map(item => ({ ...item, candles: item.candles.map(candle => ({ ...candle })) }));
  const final = changed[0]!.candles.at(-1)!;
  final.close *= 1.4; final.high = Math.max(final.high, final.close + 1);
  const rerun = buildChronologicalResearchStudy(changed, config());
  const cutoff = final.timestamp;
  const stable = (study: typeof original) => study.validation_input.runs.map(run => ({ id: run.run_id,
    trades: run.result.trades.filter(trade => Date.parse(trade.exit_date) <= cutoff) }));
  assert.deepEqual(stable(rerun), stable(original));
});

test('seed, execution latency, delayed feeds, outages and point-in-time universes are fail-closed and reproducible', () => {
  const markets = [market('BTC/USDT', 0), market('ETH/USDT', 1.1)];
  const first = buildChronologicalResearchStudy(markets, { ...config(), additional_execution_latency_bars: 2 });
  const second = buildChronologicalResearchStudy(markets, { ...config(), additional_execution_latency_bars: 2 });
  assert.deepEqual(second, first);
  assert.equal(first.validation_input.seed, 20261020);
  assert.ok(first.chronology.every(item => item.executed_at - item.source_max_timestamp >= 3 * HOUR));

  const delayed = markets.map(item => ({ ...item, data_delay_bars: 2 }));
  assert.throws(() => buildChronologicalResearchStudy(delayed, config()), /data delay/);

  const outage = markets.map(item => ({ ...item, candles: item.candles.map(candle => ({ ...candle })) }));
  outage[0]!.candles.splice(80, 1);
  assert.throws(() => buildChronologicalResearchStudy(outage, config()), /aligned|continuous/);

  const futureUniverse = markets.map(item => ({ ...item,
    universe: { ...item.universe, snapshot_at: START + HOUR } }));
  assert.throws(() => buildChronologicalResearchStudy(futureUniverse, config()), /point-in-time universe/);

  assert.throws(() => buildChronologicalResearchStudy(markets, { ...config(), created_at: '2026-10-20T20:30:00+02:00' }),
    /Invalid research metadata/);
});

test('malformed alignment, missing walk-forward coverage and run overflow fail closed', () => {
  const misaligned = [market('BTC/USDT', 0), market('ETH/USDT', 1)];
  misaligned[1]!.candles[50]!.timestamp += 1;
  assert.throws(() => buildChronologicalResearchStudy(misaligned, config()), /share timestamps|continuous/);
  assert.throws(() => buildChronologicalResearchStudy([market('BTC/USDT', 0), market('ETH/USDT', 1)],
    { ...config(), walk_forward_train_bars: 260 }), /No complete walk-forward/);
  assert.throws(() => buildChronologicalResearchStudy([market('BTC/USDT', 0), market('ETH/USDT', 1)],
    { ...config(), max_runs: 2 }), /run cap exceeded/);
  assert.throws(() => buildChronologicalResearchStudy([market('BTC/USDT', 0), market('ETH/USDT', 1)],
    { ...config(), sizing: { ...config().sizing, atr_take_profit_multiple: 0 } }), /Invalid research sizing/);
});
