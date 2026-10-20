import type { ChronologicalResearchConfig, MarketResearchSeries } from './strategy-research-types.ts';

export function selectWalkForwardParameter(scores: ReadonlyArray<{
  parameter_id: string;
  gross_pnl: number;
  net_pnl: number;
}>): string {
  if (!scores.length || new Set(scores.map(score => score.parameter_id)).size !== scores.length ||
      scores.some(score => !score.parameter_id || !Number.isFinite(score.gross_pnl) || !Number.isFinite(score.net_pnl))) {
    throw new Error('Invalid walk-forward training scores');
  }
  return [...scores].sort((left, right) => right.net_pnl - left.net_pnl ||
    left.parameter_id.localeCompare(right.parameter_id))[0]!.parameter_id;
}

function positiveInteger(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value < 1) throw new Error(`${label} must be a positive integer`);
}

export function validateConfiguration(config: ChronologicalResearchConfig): void {
  if (config.schema_version !== 1 || !Number.isFinite(Date.parse(config.created_at))) throw new Error('Invalid research metadata');
  if (!['research', 'simulation', 'validation'].includes(config.phase)) throw new Error('Execution phases are forbidden');
  if (!Number.isFinite(config.initial_capital) || config.initial_capital <= 0) throw new Error('Invalid initial capital');
  if (!(config.in_sample_fraction > 0.2 && config.in_sample_fraction < 0.9)) throw new Error('Invalid chronological split');
  positiveInteger(config.walk_forward_train_bars, 'walk_forward_train_bars');
  positiveInteger(config.walk_forward_test_bars, 'walk_forward_test_bars');
  positiveInteger(config.max_walk_forward_windows, 'max_walk_forward_windows');
  if (!Number.isSafeInteger(config.embargo_bars) || config.embargo_bars < 1) throw new Error('An embargo is required');
  if (!Number.isSafeInteger(config.max_runs) || config.max_runs < 1) throw new Error('Invalid run cap');
  if (!config.parameters.length || new Set(config.parameters.map(item => item.id)).size !== config.parameters.length) throw new Error('Parameter sets must be non-empty and unique');
  for (const parameters of config.parameters) {
    for (const [label, value] of Object.entries({ fast_period: parameters.fast_period, slow_period: parameters.slow_period,
      rsi_period: parameters.rsi_period, atr_period: parameters.atr_period, zscore_period: parameters.zscore_period })) positiveInteger(value, label);
    if (parameters.fast_period >= parameters.slow_period || !Number.isFinite(parameters.zscore_entry) || parameters.zscore_entry <= 0 ||
        !Number.isFinite(parameters.trend_weight) || parameters.trend_weight < 0 || !Number.isFinite(parameters.reversion_weight) ||
        parameters.reversion_weight < 0 || parameters.trend_weight + parameters.reversion_weight <= 0) throw new Error(`Invalid parameter set ${parameters.id}`);
  }
  positiveInteger(config.market_filter.volume_lookback, 'volume_lookback');
  if (![config.market_filter.min_average_quote_volume, config.market_filter.max_spread_bps, config.market_filter.max_volatility_pct]
    .every(value => Number.isFinite(value) && value >= 0)) throw new Error('Invalid market filter');
  const sizing = config.sizing;
  if (![sizing.risk_per_trade_pct, sizing.atr_stop_multiple, sizing.atr_take_profit_multiple, sizing.max_market_allocation_pct,
    sizing.max_gross_exposure_pct, sizing.min_notional]
    .every(value => Number.isFinite(value) && value > 0) || sizing.risk_per_trade_pct > 100 ||
    sizing.max_market_allocation_pct > 100 || sizing.max_gross_exposure_pct > 100) throw new Error('Invalid research sizing');
  positiveInteger(config.diversification.correlation_lookback, 'correlation_lookback');
  positiveInteger(config.diversification.max_simultaneous_markets, 'max_simultaneous_markets');
  if (!(config.diversification.max_absolute_correlation >= 0 && config.diversification.max_absolute_correlation <= 1) ||
      !(config.diversification.minimum_consensus > 0 && config.diversification.minimum_consensus <= 1)) throw new Error('Invalid diversification constraints');
}

export function validateMarkets(markets: MarketResearchSeries[]): number {
  if (markets.length < 2 || new Set(markets.map(item => item.market)).size !== markets.length) throw new Error('At least two unique markets are required');
  const length = markets[0]?.candles.length ?? 0;
  if (length < 3) throw new Error('Insufficient market history');
  for (const market of markets) {
    if (market.candles.length !== length || !Number.isFinite(market.assumed_spread_bps) || market.assumed_spread_bps < 0) throw new Error('Markets must be aligned');
    for (let index = 0; index < market.candles.length; index += 1) {
      const candle = market.candles[index]!;
      if (!Number.isSafeInteger(candle.timestamp) || ![candle.open, candle.high, candle.low, candle.close].every(value => Number.isFinite(value) && value > 0) ||
          !Number.isFinite(candle.volume) || candle.volume < 0 || candle.high < Math.max(candle.open, candle.close, candle.low) ||
          candle.low > Math.min(candle.open, candle.close, candle.high)) throw new Error(`Invalid candles for ${market.market}`);
      if (candle.timestamp !== markets[0]!.candles[index]!.timestamp) throw new Error('Markets must share timestamps');
    }
  }
  const period = markets[0]!.candles[1]!.timestamp - markets[0]!.candles[0]!.timestamp;
  if (!Number.isSafeInteger(period) || period <= 0 || markets.some(market => market.candles.some((candle, index) =>
    index > 0 && candle.timestamp - market.candles[index - 1]!.timestamp !== period))) throw new Error('Market histories must be continuous');
  return period;
}
