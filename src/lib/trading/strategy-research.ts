import type { Candle } from '@/types/trading';
import type { BacktestTrade } from '@/types/trading-backtest';
import { buildStrategyValidationReport, calculateCostAdjustedPnl } from './strategy-validation.ts';
import type { ValidationRun } from './strategy-validation-types.ts';
import { resultFor } from './strategy-research-results.ts';
import { selectWalkForwardParameter, validateConfiguration, validateMarkets } from './strategy-research-validation.ts';
import type {
  ArbitratedSignal,
  ChronologicalResearchConfig,
  ChronologicalResearchStudy,
  DiversificationCandidate,
  DiversificationConfig,
  DiversificationDecision,
  MarketFilterConfig,
  MarketFilterResult,
  MarketResearchSeries,
  ResearchDirection,
  ResearchIndicators,
  ResearchRunResult,
  ResearchSizingConfig,
  SignalCandidate,
  StrategyParameterSet,
  WalkForwardSelection,
} from './strategy-research-types.ts';

export type * from './strategy-research-types.ts';

const round = (value: number): number => Number(value.toFixed(10));
const mean = (values: number[]): number => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;

function standardDeviation(values: number[]): number {
  if (values.length < 2) return 0;
  const average = mean(values);
  return Math.sqrt(mean(values.map(value => (value - average) ** 2)));
}

function sma(values: number[], period: number): number {
  return mean(values.slice(-period));
}

function ema(values: number[], period: number): number {
  const seed = mean(values.slice(0, period));
  const multiplier = 2 / (period + 1);
  return values.slice(period).reduce((current, value) => value * multiplier + current * (1 - multiplier), seed);
}

function rsi(values: number[], period: number): number {
  const recent = values.slice(-(period + 1));
  let gains = 0; let losses = 0;
  for (let index = 1; index < recent.length; index += 1) {
    const change = recent[index]! - recent[index - 1]!;
    if (change >= 0) gains += change; else losses -= change;
  }
  if (losses === 0) return gains === 0 ? 50 : 100;
  const relativeStrength = (gains / period) / (losses / period);
  return 100 - 100 / (1 + relativeStrength);
}

function atr(candles: Candle[], period: number): number {
  const recent = candles.slice(-(period + 1));
  const ranges = recent.slice(1).map((candle, index) => {
    const previousClose = recent[index]!.close;
    return Math.max(candle.high - candle.low, Math.abs(candle.high - previousClose), Math.abs(candle.low - previousClose));
  });
  return mean(ranges);
}

export function computeResearchIndicators(candles: readonly Candle[], parameters: StrategyParameterSet, volumeLookback: number): ResearchIndicators {
  const required = Math.max(parameters.slow_period, parameters.rsi_period + 1, parameters.atr_period + 1, parameters.zscore_period, volumeLookback);
  if (candles.length < required) throw new Error('Insufficient completed history for indicators');
  const closes = candles.map(candle => candle.close);
  const recentReturns = closes.slice(-(parameters.slow_period + 1)).slice(1).map((value, index) => value / closes.slice(-(parameters.slow_period + 1))[index]! - 1);
  const zValues = closes.slice(-parameters.zscore_period);
  const zDeviation = standardDeviation(zValues);
  return {
    close: closes.at(-1)!,
    sma_fast: round(sma(closes, parameters.fast_period)),
    sma_slow: round(sma(closes, parameters.slow_period)),
    ema_fast: round(ema(closes.slice(-Math.max(parameters.fast_period * 3, parameters.fast_period)), parameters.fast_period)),
    rsi: round(rsi(closes, parameters.rsi_period)),
    atr: round(atr([...candles], parameters.atr_period)),
    zscore: round(zDeviation > 0 ? (closes.at(-1)! - mean(zValues)) / zDeviation : 0),
    volatility_pct: round(standardDeviation(recentReturns) * 100),
    average_quote_volume: round(mean(candles.slice(-volumeLookback).map(candle => candle.volume * candle.close))),
  };
}

export function evaluateMarketFilter(indicators: ResearchIndicators, spreadBps: number, config: MarketFilterConfig): MarketFilterResult {
  const reasons: string[] = [];
  if (indicators.average_quote_volume < config.min_average_quote_volume) reasons.push('insufficient_liquidity');
  if (spreadBps > config.max_spread_bps) reasons.push('spread_too_wide');
  if (indicators.volatility_pct > config.max_volatility_pct) reasons.push('volatility_too_high');
  if (!(indicators.atr > 0)) reasons.push('zero_atr');
  return { accepted: reasons.length === 0, reasons };
}

export function buildSignalCandidates(indicators: ResearchIndicators, parameters: StrategyParameterSet): SignalCandidate[] {
  const candidates: SignalCandidate[] = [];
  const trendGap = Math.abs(indicators.sma_fast - indicators.sma_slow) / indicators.close;
  if (indicators.sma_fast > indicators.sma_slow && indicators.close > indicators.ema_fast) {
    candidates.push({ source: 'trend', direction: 'buy', confidence: Math.min(1, 0.45 + trendGap * 20), weight: parameters.trend_weight });
  } else if (indicators.sma_fast < indicators.sma_slow && indicators.close < indicators.ema_fast) {
    candidates.push({ source: 'trend', direction: 'sell', confidence: Math.min(1, 0.45 + trendGap * 20), weight: parameters.trend_weight });
  }
  if (indicators.zscore <= -parameters.zscore_entry && indicators.rsi < 45) {
    candidates.push({ source: 'mean_reversion', direction: 'buy', confidence: Math.min(1, Math.abs(indicators.zscore) / 3), weight: parameters.reversion_weight });
  } else if (indicators.zscore >= parameters.zscore_entry && indicators.rsi > 55) {
    candidates.push({ source: 'mean_reversion', direction: 'sell', confidence: Math.min(1, Math.abs(indicators.zscore) / 3), weight: parameters.reversion_weight });
  }
  return candidates;
}

export function arbitrateSignals(candidates: SignalCandidate[], minimumConsensus: number): ArbitratedSignal {
  const weight = candidates.reduce((sum, candidate) => sum + candidate.weight, 0);
  if (!candidates.length || weight <= 0) return { direction: 'hold', confidence: 0, score: 0, sources: [], reason: 'no_signal' };
  const score = candidates.reduce((sum, candidate) => sum + (candidate.direction === 'buy' ? 1 : -1) * candidate.confidence * candidate.weight, 0) / weight;
  const confidence = Math.abs(score);
  if (confidence < minimumConsensus) return { direction: 'hold', confidence: round(confidence), score: round(score), sources: candidates.map(item => item.source), reason: 'conflict_or_weak_consensus' };
  return { direction: score > 0 ? 'buy' : 'sell', confidence: round(confidence), score: round(score), sources: candidates.map(item => item.source), reason: 'weighted_consensus' };
}

export function calculateResearchPositionSize(capital: number, entryPrice: number, atrValue: number,
  config: ResearchSizingConfig, simultaneousMarkets = 1): number {
  if (![capital, entryPrice, atrValue].every(value => Number.isFinite(value) && value > 0)) return 0;
  const riskBudget = capital * config.risk_per_trade_pct / 100;
  const riskQuantity = riskBudget / (atrValue * config.atr_stop_multiple);
  const allocationCap = capital * config.max_market_allocation_pct / 100;
  const portfolioCap = capital * config.max_gross_exposure_pct / 100 / Math.max(1, simultaneousMarkets);
  const quantity = Math.min(riskQuantity, allocationCap / entryPrice, portfolioCap / entryPrice);
  return quantity * entryPrice >= config.min_notional ? round(quantity) : 0;
}

export function resolveResearchExit(candle: Candle, direction: Exclude<ResearchDirection, 'hold'>, atrValue: number,
  config: ResearchSizingConfig): { exit_price: number; exit_reason: BacktestTrade['exit_reason'] } {
  if (![candle.open, candle.high, candle.low, candle.close, atrValue, config.atr_stop_multiple, config.atr_take_profit_multiple]
    .every(value => Number.isFinite(value) && value > 0)) throw new Error('Invalid research exit inputs');
  const long = direction === 'buy';
  const stop = candle.open + (long ? -1 : 1) * atrValue * config.atr_stop_multiple;
  const target = candle.open + (long ? 1 : -1) * atrValue * config.atr_take_profit_multiple;
  const stopHit = long ? candle.low <= stop : candle.high >= stop;
  const targetHit = target > 0 && (long ? candle.high >= target : candle.low <= target);

  // The intrabar path is unknowable from OHLC alone. When both levels are
  // touched, resolve the adverse stop first so the research cannot benefit
  // from optimistic ordering that was not present in the source data.
  if (stopHit) return { exit_price: round(stop), exit_reason: 'stop_loss' };
  if (targetHit) return { exit_price: round(target), exit_reason: 'take_profit' };
  return { exit_price: candle.close, exit_reason: 'timeout' };
}

function correlation(left: number[], right: number[]): number | null {
  const length = Math.min(left.length, right.length);
  if (length < 3) return null;
  const l = left.slice(-length); const r = right.slice(-length);
  const lm = mean(l); const rm = mean(r);
  let numerator = 0; let ld = 0; let rd = 0;
  for (let index = 0; index < length; index += 1) {
    const lv = l[index]! - lm; const rv = r[index]! - rm;
    numerator += lv * rv; ld += lv * lv; rd += rv * rv;
  }
  return ld > 0 && rd > 0 ? numerator / Math.sqrt(ld * rd) : null;
}

function diversificationRejection(candidate: DiversificationCandidate, accepted: DiversificationCandidate[],
  config: DiversificationConfig): string | null {
  const history = candidate.returns.slice(-config.correlation_lookback);
  if (history.length < config.correlation_lookback) return 'insufficient_correlation_history';
  if (history.some(value => !Number.isFinite(value))) return 'invalid_correlation_history';
  if (accepted.length >= config.max_simultaneous_markets) return 'max_simultaneous_markets';
  for (const other of accepted) {
    if (other.signal.direction !== candidate.signal.direction) continue;
    const coefficient = correlation(history, other.returns.slice(-config.correlation_lookback));
    if (coefficient === null || !Number.isFinite(coefficient)) return 'indeterminate_correlation';
    if (Math.abs(coefficient) > config.max_absolute_correlation) return 'correlation_cap';
  }
  return null;
}

export function selectDiversifiedSignals(candidates: DiversificationCandidate[], config: DiversificationConfig): DiversificationDecision {
  const accepted: DiversificationCandidate[] = [];
  const rejected: DiversificationDecision['rejected'] = [];
  const ranked = [...candidates].filter(item => item.signal.direction !== 'hold')
    .sort((left, right) => right.signal.confidence - left.signal.confidence || left.market.localeCompare(right.market));
  for (const candidate of ranked) {
    const rejection = diversificationRejection(candidate, accepted, config);
    if (rejection) rejected.push({ market: candidate.market, reason: rejection });
    else accepted.push(candidate);
  }
  return { accepted, rejected };
}

function returnsUntil(candles: Candle[], index: number, lookback: number): number[] {
  const closes = candles.slice(Math.max(0, index - lookback), index + 1).map(candle => candle.close);
  return closes.slice(1).map((value, offset) => value / closes[offset]! - 1);
}

function increment(record: Record<string, number>, key: string): void { record[key] = (record[key] ?? 0) + 1; }

function runRange(markets: MarketResearchSeries[], config: ChronologicalResearchConfig, parameters: StrategyParameterSet,
  split: ResearchRunResult['split'], windowId: string, start: number, end: number, period: number): ResearchRunResult {
  const trades = new Map(markets.map(market => [market.market, [] as BacktestTrade[]]));
  const chronology: ResearchRunResult['chronology'] = [];
  const filterRejections: Record<string, number> = {}; const diversificationRejections: Record<string, number> = {};
  const lastEntry = new Map<string, number>();
  const warmup = Math.max(parameters.slow_period, parameters.rsi_period + 1, parameters.atr_period + 1,
    parameters.zscore_period, config.market_filter.volume_lookback);
  for (let index = Math.max(start, warmup - 1); index < end - 1; index += 1) {
    const eligible: DiversificationCandidate[] = [];
    for (const market of markets) {
      const previous = lastEntry.get(market.market);
      if (previous !== undefined && index - previous < config.opportunity_frequency.min_bars_between_entries) continue;
      const indicators = computeResearchIndicators(market.candles.slice(0, index + 1), parameters, config.market_filter.volume_lookback);
      const filter = evaluateMarketFilter(indicators, market.assumed_spread_bps, config.market_filter);
      if (!filter.accepted) { for (const reason of filter.reasons) increment(filterRejections, reason); continue; }
      const signal = arbitrateSignals(buildSignalCandidates(indicators, parameters), config.diversification.minimum_consensus);
      if (signal.direction === 'hold') continue;
      eligible.push({ market: market.market, signal, returns: returnsUntil(market.candles, index, config.diversification.correlation_lookback) });
    }
    const diversified = selectDiversifiedSignals(eligible, config.diversification);
    for (const item of diversified.rejected) increment(diversificationRejections, item.reason);
    for (const selected of diversified.accepted) {
      const market = markets.find(item => item.market === selected.market)!;
      const direction = selected.signal.direction;
      if (direction === 'hold') continue;
      const entry = market.candles[index + 1]!;
      const indicators = computeResearchIndicators(market.candles.slice(0, index + 1), parameters, config.market_filter.volume_lookback);
      const quantity = calculateResearchPositionSize(config.initial_capital, entry.open, indicators.atr, config.sizing, diversified.accepted.length);
      if (quantity <= 0) { increment(filterRejections, 'below_minimum_notional'); continue; }
      const exit = resolveResearchExit(entry, direction, indicators.atr, config.sizing);
      const pnl = (direction === 'buy' ? exit.exit_price - entry.open : entry.open - exit.exit_price) * quantity;
      const runId = `${parameters.id}-${split}-${windowId}-${market.market}`;
      trades.get(market.market)!.push({ entry_date: new Date(entry.timestamp).toISOString(), exit_date: new Date(entry.timestamp + period).toISOString(),
        side: direction, entry_price: entry.open, exit_price: exit.exit_price, quantity, pnl: round(pnl),
        pnl_pct: round(pnl / (entry.open * quantity) * 100), fees: 0, signal_confidence: selected.signal.confidence,
        exit_reason: exit.exit_reason });
      chronology.push({ run_id: runId, market: market.market, source_max_timestamp: market.candles[index]!.timestamp,
        signal_at: market.candles[index]!.timestamp + period, executed_at: entry.timestamp, exited_at: entry.timestamp + period,
        future_observations_used: false });
      lastEntry.set(market.market, index);
    }
  }
  return { split, window_id: windowId, parameter_id: parameters.id,
    results: new Map(markets.map(market => [market.market, resultFor(market, trades.get(market.market)!, config, parameters, start, end, period)])),
    chronology, filter_rejections: filterRejections, diversification_rejections: diversificationRejections };
}

function benchmarkReturn(market: MarketResearchSeries, start: number, end: number): number {
  const first = market.candles[start]?.open; const last = market.candles[end - 1]?.close;
  return first && last ? round((last / first - 1) * 100) : 0;
}

function mergeCounts(target: Record<string, number>, source: Record<string, number>): void {
  for (const [key, value] of Object.entries(source)) target[key] = (target[key] ?? 0) + value;
}

function validationRuns(run: ResearchRunResult, markets: MarketResearchSeries[], parameters: StrategyParameterSet,
  start: number, end: number): ValidationRun[] {
  return markets.map(market => ({ run_id: `${parameters.id}-${run.split}-${run.window_id}-${market.market}`,
    strategy_id: parameters.id, strategy_family: 't05-composite', market: market.market, split: run.split,
    window_id: run.window_id, parameters: { ...parameters }, benchmark_return_pct: benchmarkReturn(market, start, end),
    result: run.results.get(market.market)! }));
}

export function buildChronologicalResearchStudy(markets: MarketResearchSeries[], config: ChronologicalResearchConfig): ChronologicalResearchStudy {
  validateConfiguration(config);
  const period = validateMarkets(markets); const length = markets[0]!.candles.length;
  const splitIndex = Math.floor(length * config.in_sample_fraction);
  const oosStart = splitIndex + config.embargo_bars;
  if (oosStart >= length - 1) throw new Error('Insufficient out-of-sample history after embargo');
  const runs: ValidationRun[] = []; const chronology: ChronologicalResearchStudy['chronology'] = [];
  const filterRejections: Record<string, number> = {}; const diversificationRejections: Record<string, number> = {};
  const collect = (run: ResearchRunResult, parameters: StrategyParameterSet, start: number, end: number): void => {
    runs.push(...validationRuns(run, markets, parameters, start, end)); chronology.push(...run.chronology);
    mergeCounts(filterRejections, run.filter_rejections); mergeCounts(diversificationRejections, run.diversification_rejections);
  };
  for (const parameters of config.parameters) {
    collect(runRange(markets, config, parameters, 'in_sample', 'chronological-is', 0, splitIndex, period), parameters, 0, splitIndex);
    collect(runRange(markets, config, parameters, 'out_of_sample', 'chronological-oos', oosStart, length, period), parameters, oosStart, length);
  }
  const selections: WalkForwardSelection[] = [];
  let trainStart = 0; let windowNumber = 1;
  while (windowNumber <= config.max_walk_forward_windows) {
    const trainEnd = trainStart + config.walk_forward_train_bars;
    const testStart = trainEnd + config.embargo_bars;
    const testEnd = testStart + config.walk_forward_test_bars;
    if (testEnd > length) break;
    const training = config.parameters.map(parameters => {
      const run = runRange(markets, config, parameters, 'in_sample', `wf-${windowNumber}-training`, trainStart, trainEnd, period);
      const validation = validationRuns(run, markets, parameters, trainStart, trainEnd);
      return { parameters, run,
        gross_pnl: [...run.results.values()].reduce((sum, result) => sum + result.summary.total_pnl, 0),
        net_pnl: validation.reduce((sum, candidate) => sum + calculateCostAdjustedPnl(candidate, config.costs), 0) };
    });
    const selectedId = selectWalkForwardParameter(training.map(candidate => ({ parameter_id: candidate.parameters.id,
      gross_pnl: candidate.gross_pnl, net_pnl: candidate.net_pnl })));
    const selected = training.find(candidate => candidate.parameters.id === selectedId)!;
    const windowId = `wf-${windowNumber}`;
    const testRun = runRange(markets, config, selected.parameters, 'walk_forward', windowId, testStart, testEnd, period);
    collect(testRun, selected.parameters, testStart, testEnd);
    selections.push({ window_id: windowId, training_start: markets[0]!.candles[trainStart]!.timestamp,
      training_end: markets[0]!.candles[trainEnd - 1]!.timestamp + period, embargo_start: markets[0]!.candles[trainEnd]!.timestamp,
      embargo_end: markets[0]!.candles[testStart - 1]!.timestamp + period, test_start: markets[0]!.candles[testStart]!.timestamp,
      test_end: markets[0]!.candles[testEnd - 1]!.timestamp + period, selected_parameter_id: selected.parameters.id,
      training_gross_pnl: round(selected.gross_pnl), training_net_pnl: round(selected.net_pnl) });
    trainStart += config.walk_forward_test_bars;
    windowNumber += 1;
  }
  if (!selections.length) throw new Error('No complete walk-forward window');
  if (runs.length > config.max_runs) throw new Error('Research run cap exceeded');
  if (chronology.some(item => item.source_max_timestamp >= item.executed_at || item.signal_at > item.executed_at || item.executed_at >= item.exited_at)) {
    throw new Error('Chronology proof failed');
  }
  const validationInput = { schema_version: 1 as const, phase: config.phase, created_at: config.created_at,
    opportunity_frequency: config.opportunity_frequency, costs: config.costs, stress_scenarios: config.stress_scenarios,
    runs, max_runs: config.max_runs };
  const validationReport = buildStrategyValidationReport(validationInput);
  const suspected = validationReport.overfitting.filter(item => item.suspected).map(item => item.strategy_id);
  const unstable = validationReport.sensitivity.filter(item => item.unstable).map(item => item.strategy_family);
  const beatingBaseline = validationReport.comparison.filter(item => item.excess_return_pct > 0).map(item => item.strategy_id);
  return { validation_input: validationInput, chronology, walk_forward_selections: selections,
    baselines: runs.map(run => ({ run_id: run.run_id, buy_and_hold_return_pct: run.benchmark_return_pct, cash_return_pct: 0 as const })),
    robustness: { markets: markets.length, parameter_variants: config.parameters.length, walk_forward_windows: selections.length,
      suspected_overfit_strategy_ids: suspected, unstable_strategy_families: unstable,
      oos_strategies_beating_buy_and_hold: beatingBaseline, verdict: suspected.length || unstable.length ? 'caution' : 'pass' },
    filter_rejections: filterRejections, diversification_rejections: diversificationRejections };
}
