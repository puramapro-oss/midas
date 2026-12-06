import { createHash } from 'node:crypto';

import type {
  AdjustedTrade,
  CostModel,
  OpportunityFrequency,
  ResearchPhase,
  RunMetrics,
  StrategyValidationInput,
  StrategyValidationReport,
  ValidationRun,
} from './strategy-validation-types.ts';

export type * from './strategy-validation-types.ts';

const finiteNonNegative = (value: number): boolean => Number.isFinite(value) && value >= 0;
const round = (value: number): number => Number(value.toFixed(10));

function stableValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stableValue);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => [key, stableValue(item)]));
  }
  return value;
}

function fingerprint(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(stableValue(value))).digest('hex');
}

function validateInput(input: StrategyValidationInput): asserts input is StrategyValidationInput & { phase: ResearchPhase } {
  if (!['research', 'simulation', 'validation'].includes(input.phase)) {
    throw new Error('Real execution is forbidden in strategy validation');
  }
  if (input.schema_version !== 1 || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(input.created_at) ||
      new Date(input.created_at).toISOString() !== input.created_at || !Number.isSafeInteger(input.seed) || input.seed < 0) {
    throw new Error('Invalid experiment metadata');
  }
  if (!Number.isSafeInteger(input.max_runs) || input.max_runs < 1 || input.runs.length > input.max_runs) throw new Error('Experiment run limit exceeded');
  const costs = input.costs;
  if (![costs.fee_rate, costs.commission_per_trade, costs.spread_bps, costs.slippage_bps,
    costs.liquidity_impact_bps, costs.funding_bps_per_period].every(finiteNonNegative) || costs.fee_rate >= 1 ||
      !Number.isSafeInteger(costs.funding_period_ms) || costs.funding_period_ms < 1) {
    throw new Error('Invalid cost model');
  }
  const frequency = input.opportunity_frequency;
  if (!Number.isSafeInteger(frequency.min_bars_between_entries) || frequency.min_bars_between_entries < 0 ||
      (frequency.max_entries_per_1000_bars !== null && (!Number.isSafeInteger(frequency.max_entries_per_1000_bars) || frequency.max_entries_per_1000_bars < 1))) {
    throw new Error('Invalid opportunity frequency');
  }
  if (!input.runs.length || new Set(input.runs.map(run => run.run_id)).size !== input.runs.length) throw new Error('Runs must be non-empty and uniquely identified');
  for (const scenario of input.stress_scenarios) {
    if (!scenario.id || !finiteNonNegative(scenario.cost_multiplier) || !finiteNonNegative(scenario.liquidity_impact_multiplier) ||
        !Number.isFinite(scenario.pnl_shock_pct) || scenario.pnl_shock_pct < 0 || scenario.pnl_shock_pct > 100) throw new Error('Invalid stress scenario');
  }
}

function adjustedTrades(run: ValidationRun, costs: CostModel): AdjustedTrade[] {
  if (run.result.config.fee_rate !== 0 || run.result.config.slippage_pct !== 0) {
    throw new Error(`Run ${run.run_id} is not a gross, zero-cost simulation`);
  }
  return run.result.trades.map(trade => {
    const notional = (trade.entry_price + trade.exit_price) * trade.quantity;
    const entryTime = Date.parse(trade.entry_date);
    const exitTime = Date.parse(trade.exit_date);
    if (![trade.entry_price, trade.exit_price, trade.quantity, trade.pnl, trade.pnl_pct, trade.fees,
      trade.signal_confidence, notional, entryTime, exitTime].every(Number.isFinite) || trade.quantity <= 0 || notional <= 0 ||
      trade.fees !== 0 || exitTime < entryTime || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(trade.entry_date) ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(trade.exit_date)) {
      throw new Error(`Run ${run.run_id} contains an invalid trade`);
    }
    const feeCost = notional * costs.fee_rate;
    const spreadCost = notional * costs.spread_bps / 20_000;
    const slippageCost = notional * costs.slippage_bps / 10_000;
    const liquidityCost = notional * costs.liquidity_impact_bps / 10_000;
    const fundingCost = trade.entry_price * trade.quantity * costs.funding_bps_per_period / 10_000 *
      ((exitTime - entryTime) / costs.funding_period_ms);
    const netPnl = trade.pnl - feeCost - costs.commission_per_trade - spreadCost - slippageCost - liquidityCost - fundingCost;
    return { ...trade, gross_pnl: trade.pnl, fee_cost: feeCost, commission_cost: costs.commission_per_trade,
      spread_cost: spreadCost, slippage_cost: slippageCost, liquidity_cost: liquidityCost, funding_cost: fundingCost, net_pnl: netPnl };
  });
}

export function calculateCostAdjustedPnl(run: ValidationRun, costs: CostModel): number {
  return round(adjustedTrades(run, costs).reduce((sum, trade) => sum + trade.net_pnl, 0));
}

function enforceOpportunityFrequency(run: ValidationRun, frequency: OpportunityFrequency): void {
  const period = run.result.summary.metric_basis.period_ms;
  const entries = [...run.result.trades].map(trade => Date.parse(trade.entry_date)).sort((a, b) => a - b);
  if (!Number.isSafeInteger(period) || period <= 0 || entries.some(time => !Number.isFinite(time))) throw new Error(`Run ${run.run_id} has no valid bar period`);
  for (let index = 1; index < entries.length; index += 1) {
    if ((entries[index]! - entries[index - 1]!) / period < frequency.min_bars_between_entries) {
      throw new Error(`Run ${run.run_id} violates opportunity frequency`);
    }
  }
  const curve = run.result.equity_curve;
  const bars = curve.length > 1 ? curve.length - 1 : 0;
  if (frequency.max_entries_per_1000_bars !== null && bars > 0 && entries.length * 1000 / bars > frequency.max_entries_per_1000_bars) {
    throw new Error(`Run ${run.run_id} exceeds opportunity density`);
  }
}

function metricsFor(run: ValidationRun, costs: CostModel): RunMetrics {
  const trades = adjustedTrades(run, costs);
  const initial = run.result.config.initial_capital;
  if (!Number.isFinite(initial) || initial <= 0) throw new Error(`Run ${run.run_id} has invalid capital`);
  let equity = initial;
  let peak = initial;
  let maxDrawdownPct = 0;
  for (const trade of [...trades].sort((a, b) => Date.parse(a.exit_date) - Date.parse(b.exit_date))) {
    equity += trade.net_pnl;
    peak = Math.max(peak, equity);
    maxDrawdownPct = Math.max(maxDrawdownPct, peak > 0 ? (peak - equity) / peak * 100 : 100);
  }
  const start = run.result.equity_curve[0]?.timestamp;
  const end = run.result.equity_curve.at(-1)?.timestamp;
  const duration = start !== undefined && end !== undefined ? Math.max(0, end - start) : 0;
  const occupied = trades.reduce((sum, trade) => sum + Math.max(0, Date.parse(trade.exit_date) - Date.parse(trade.entry_date)), 0);
  const netPnl = trades.reduce((sum, trade) => sum + trade.net_pnl, 0);
  const returnPct = netPnl / initial * 100;
  return { run_id: run.run_id, strategy_id: run.strategy_id, strategy_family: run.strategy_family, market: run.market,
    split: run.split, window_id: run.window_id, parameters: run.parameters, trades: trades.length, net_pnl: round(netPnl),
    return_pct: round(returnPct), benchmark_return_pct: run.benchmark_return_pct,
    excess_return_pct: round(returnPct - run.benchmark_return_pct), max_drawdown_pct: round(maxDrawdownPct),
    exposure_pct: round(duration > 0 ? Math.min(100, occupied / duration * 100) : 0),
    win_rate_pct: trades.length ? round(trades.filter(trade => trade.net_pnl > 0).length / trades.length * 100) : null,
    adjusted_trades: trades };
}

function grouped<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
  const result = new Map<string, T[]>();
  for (const item of items) result.set(key(item), [...(result.get(key(item)) ?? []), item]);
  return result;
}

const mean = (values: number[]): number => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;

function maxDrawdownFromPnl(initial: number, values: number[]): number {
  let equity = initial;
  let peak = initial;
  let maximum = 0;
  for (const value of values) {
    equity += value;
    peak = Math.max(peak, equity);
    maximum = Math.max(maximum, peak > 0 ? (peak - equity) / peak * 100 : 100);
  }
  return round(maximum);
}

function correlation(left: number[], right: number[]): number | null {
  if (left.length !== right.length || left.length < 2) return null;
  const lm = mean(left); const rm = mean(right);
  let numerator = 0; let ld = 0; let rd = 0;
  for (let index = 0; index < left.length; index += 1) {
    const l = left[index]! - lm; const r = right[index]! - rm;
    numerator += l * r; ld += l * l; rd += r * r;
  }
  return ld > 0 && rd > 0 ? round(numerator / Math.sqrt(ld * rd)) : null;
}

function buildCorrelations(runs: RunMetrics[]): StrategyValidationReport['correlations'] {
  const oos = runs.filter(run => run.split === 'out_of_sample');
  const series = new Map<string, Map<string, number>>();
  for (const [market, marketRuns] of grouped(oos, run => run.market)) {
    const buckets = new Map<string, number>();
    for (const trade of marketRuns.flatMap(run => run.adjusted_trades)) {
      const day = trade.exit_date.slice(0, 10);
      buckets.set(day, (buckets.get(day) ?? 0) + trade.net_pnl);
    }
    series.set(market, buckets);
  }
  const markets = [...series.keys()].sort();
  return Object.fromEntries(markets.map(left => [left, Object.fromEntries(markets.map(right => {
    const days = [...new Set([...series.get(left)!.keys(), ...series.get(right)!.keys()])].sort();
    const lv = days.map(day => series.get(left)!.get(day) ?? 0);
    const rv = days.map(day => series.get(right)!.get(day) ?? 0);
    return [right, left === right ? 1 : correlation(lv, rv)];
  }))]));
}

export function buildStrategyValidationReport(input: StrategyValidationInput): StrategyValidationReport {
  validateInput(input);
  const runs = input.runs.map(run => {
    if (!run.run_id || !run.strategy_id || !run.strategy_family || !run.market || !run.window_id || !Number.isFinite(run.benchmark_return_pct)) {
      throw new Error('Invalid validation run');
    }
    enforceOpportunityFrequency(run, input.opportunity_frequency);
    return metricsFor(run, input.costs);
  });
  const strategyGroups = grouped(runs, run => run.strategy_id);
  const comparison = [...strategyGroups].filter(([, all]) => all.some(run => run.split === 'out_of_sample')).map(([strategyId, all]) => {
    const oos = all.filter(run => run.split === 'out_of_sample');
    return { strategy_id: strategyId, out_of_sample_return_pct: round(mean(oos.map(run => run.return_pct))),
      excess_return_pct: round(mean(oos.map(run => run.excess_return_pct))),
      max_drawdown_pct: round(Math.max(0, ...oos.map(run => run.max_drawdown_pct))),
      markets: new Set(oos.map(run => run.market)).size };
  }).sort((a, b) => b.excess_return_pct - a.excess_return_pct || a.strategy_id.localeCompare(b.strategy_id));
  const walkForward = [...strategyGroups].map(([strategyId, all]) => {
    const windows = all.filter(run => run.split === 'walk_forward');
    return { strategy_id: strategyId, windows: windows.length, mean_return_pct: round(mean(windows.map(run => run.return_pct))),
      positive_windows_pct: round(windows.length ? windows.filter(run => run.return_pct > 0).length / windows.length * 100 : 0) };
  });
  const stressTests = input.stress_scenarios.flatMap(scenario => [...strategyGroups]
    .filter(([, all]) => all.some(run => run.split === 'out_of_sample')).map(([strategyId, all]) => {
    const oos = all.filter(run => run.split === 'out_of_sample');
    const capital = oos.reduce((sum, run) => sum + input.runs.find(source => source.run_id === run.run_id)!.result.config.initial_capital, 0);
    const pnl = oos.flatMap(run => run.adjusted_trades).map(trade => {
      const nonLiquidityCosts = trade.fee_cost + trade.commission_cost + trade.spread_cost + trade.slippage_cost + trade.funding_cost;
      return trade.gross_pnl * (1 - scenario.pnl_shock_pct / 100) - nonLiquidityCosts * scenario.cost_multiplier - trade.liquidity_cost * scenario.liquidity_impact_multiplier;
    });
    return { scenario_id: scenario.id, strategy_id: strategyId, stressed_return_pct: round(capital > 0 ? pnl.reduce((sum, value) => sum + value, 0) / capital * 100 : 0),
      stressed_max_drawdown_pct: maxDrawdownFromPnl(capital || 1, pnl) };
  }));
  const sensitivity = [...grouped(runs.filter(run => run.split === 'out_of_sample'), run => run.strategy_family)].map(([family, variants]) => {
    const byParameters = grouped(variants, run => JSON.stringify(stableValue(run.parameters)));
    const returns = [...byParameters.values()].map(items => mean(items.map(item => item.return_pct)));
    const range = returns.length ? Math.max(...returns) - Math.min(...returns) : 0;
    return { strategy_family: family, variants: returns.length, return_range_pct: round(range), unstable: returns.length > 1 && range > 10 };
  });
  const overfitting = [...strategyGroups].map(([strategyId, all]) => {
    const is = all.filter(run => run.split === 'in_sample'); const oos = all.filter(run => run.split === 'out_of_sample');
    const isReturn = is.length ? mean(is.map(run => run.return_pct)) : null;
    const oosReturn = oos.length ? mean(oos.map(run => run.return_pct)) : null;
    const degradation = isReturn !== null && oosReturn !== null ? isReturn - oosReturn : null;
    return { strategy_id: strategyId, in_sample_return_pct: isReturn === null ? null : round(isReturn),
      out_of_sample_return_pct: oosReturn === null ? null : round(oosReturn), degradation_pct: degradation === null ? null : round(degradation),
      suspected: degradation !== null && isReturn! > 0 && degradation > Math.max(5, Math.abs(isReturn!) * 0.5) };
  });
  const performanceDrift = [...strategyGroups].map(([strategyId, all]) => {
    const trades = all.filter(run => run.split === 'out_of_sample').flatMap(run => run.adjusted_trades)
      .sort((a, b) => Date.parse(a.exit_date) - Date.parse(b.exit_date));
    if (trades.length < 2) return { strategy_id: strategyId, early_return_pct: null, late_return_pct: null, drift_pct: null, deteriorating: false };
    const midpoint = Math.floor(trades.length / 2); const capital = all[0] ? input.runs.find(run => run.run_id === all[0]!.run_id)!.result.config.initial_capital : 1;
    const early = trades.slice(0, midpoint).reduce((sum, trade) => sum + trade.net_pnl, 0) / capital * 100;
    const late = trades.slice(midpoint).reduce((sum, trade) => sum + trade.net_pnl, 0) / capital * 100;
    return { strategy_id: strategyId, early_return_pct: round(early), late_return_pct: round(late), drift_pct: round(late - early), deteriorating: late < early };
  });
  const reportWithoutId = { schema_version: 1 as const, created_at: input.created_at, phase: input.phase,
    disclaimer: 'historical_simulation_does_not_guarantee_future_returns' as const,
    separation: { real_execution: false as const, accepts_orders: false as const, accepts_credentials: false as const },
    assumptions: { gross_input_required: true as const, deterministic_seed: input.seed,
      costs: input.costs, opportunity_frequency: input.opportunity_frequency },
    runs, comparison, walk_forward: walkForward, stress_tests: stressTests, correlations: buildCorrelations(runs), sensitivity,
    overfitting, performance_drift: performanceDrift,
    journal: input.runs.map(run => ({ run_id: run.run_id, input_fingerprint: fingerprint(run), outcome: 'completed' as const })),
    warnings: ['research_simulation_validation_only', 'gross_zero_cost_runs_required', 'stress_tests_reprice_recorded_trades',
      'correlations_use_daily_realized_pnl', 'historical_results_are_not_future_returns'] };
  return { ...reportWithoutId, report_id: fingerprint(reportWithoutId) };
}

export function serializeStrategyValidationReport(report: StrategyValidationReport): string {
  return `${JSON.stringify(stableValue(report), null, 2)}\n`;
}
