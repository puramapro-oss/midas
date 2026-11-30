// Synthetic test data only. These fixtures do not qualify historical data or real orders.
import { buildChronologicalResearchStudy, calculateResearchPositionSize, resolveResearchExit,
  type ChronologicalResearchConfig, type MarketResearchSeries, type StrategyParameterSet } from './strategy-research.ts';
import { adversePrice } from './strategy-research-execution.ts';

export const HOUR = 3_600_000;
export const START = Date.parse('2025-01-01T00:00:00Z');

export const conservative: StrategyParameterSet = { id: 'balanced-12-30', fast_period: 12, slow_period: 30,
  rsi_period: 14, atr_period: 14, zscore_period: 20, zscore_entry: 1.1, trend_weight: 0.65, reversion_weight: 0.35 };
export const responsive: StrategyParameterSet = { ...conservative, id: 'responsive-8-24', fast_period: 8, slow_period: 24,
  zscore_period: 16, zscore_entry: 0.9, trend_weight: 0.55, reversion_weight: 0.45 };

export function market(name: string, phase: number, direction = 1): MarketResearchSeries {
  const candles = Array.from({ length: 270 }, (_, index) => {
    const trend = direction * index * 0.045;
    const cycle = Math.sin(index / 5 + phase) * 3.8 + Math.sin(index / 17 + phase) * 2;
    const close = 100 + trend + cycle;
    const previous = index === 0 ? close : 100 + direction * (index - 1) * 0.045 + Math.sin((index - 1) / 5 + phase) * 3.8 + Math.sin((index - 1) / 17 + phase) * 2;
    const open = previous + Math.sin(index * 1.7 + phase) * 0.25;
    return { timestamp: START + index * HOUR, open, close, high: Math.max(open, close) + 0.8,
      low: Math.min(open, close) - 0.8, volume: 20_000 + index * 10 };
  });
  return { market: name, assumed_spread_bps: name.startsWith('BTC') ? 3 : 5, data_delay_bars: 0,
    execution_constraints: { min_quantity: 0.001, quantity_step: 0.001, price_tick: 0.01 },
    universe: { selection: 'point_in_time', snapshot_at: START - HOUR, membership_start: START - HOUR,
      membership_end: null }, candles };
}

export function config(): ChronologicalResearchConfig {
  return { schema_version: 1, seed: 20261020, created_at: '2026-10-20T18:30:00.000Z', phase: 'validation', timeframe: '1h',
    initial_capital: 10_000, in_sample_fraction: 0.6, embargo_bars: 2, additional_execution_latency_bars: 0,
    max_data_delay_bars: 0, walk_forward_train_bars: 100,
    walk_forward_test_bars: 30, max_walk_forward_windows: 4, parameters: [conservative, responsive],
    market_filter: { volume_lookback: 20, min_average_quote_volume: 500_000, max_spread_bps: 12, max_volatility_pct: 5 },
    sizing: { risk_per_trade_pct: 0.5, atr_stop_multiple: 2, atr_take_profit_multiple: 3, max_market_allocation_pct: 20,
      max_gross_exposure_pct: 30, min_notional: 25 },
    diversification: { correlation_lookback: 30, max_absolute_correlation: 0.85, max_simultaneous_markets: 2, minimum_consensus: 0.2 },
    opportunity_frequency: { min_bars_between_entries: 3, max_entries_per_1000_bars: 400 },
    costs: { fee_rate: 0.001, commission_per_trade: 0.1, spread_bps: 4, slippage_bps: 3, liquidity_impact_bps: 2,
      funding_bps_per_period: 1, funding_period_ms: 8 * HOUR },
    stress_scenarios: [{ id: 'flash-crash', cost_multiplier: 4, pnl_shock_pct: 55, liquidity_impact_multiplier: 10 }],
    max_runs: 40 };
}

export function netSizingFixture() {
  const sizing = { ...config().sizing, risk_per_trade_pct: 1, atr_stop_multiple: 1,
    max_market_allocation_pct: 100, max_gross_exposure_pct: 100, min_notional: 1 };
  const constraints = { min_quantity: 1, quantity_step: 1, price_tick: 0.01 };
  const costs = { fee_rate: 0, commission_per_trade: 1, spread_bps: 0, slippage_bps: 0,
    liquidity_impact_bps: 0, funding_bps_per_period: 0, funding_period_ms: 86_400_000 };
  const context = { costs, direction: 'buy' as const, holding_period_ms: HOUR, stop_reference_price: 100 };
  return { sizing, constraints, costs, context };
}

export function netStopRun(quantity: number) {
  // Reuse a complete result shape; change only the synthetic stop trade.
  const template = buildChronologicalResearchStudy([market('BTC/USDT', 0), market('ETH/USDT', 1.1)], config())
    .validation_input.runs[0]!;
  return { ...template, result: { ...template.result, trades: [{
    entry_date: new Date(START).toISOString(), exit_date: new Date(START + HOUR).toISOString(),
    side: 'buy' as const, entry_price: 100, exit_price: 99, quantity,
    pnl: -quantity, pnl_pct: -1, fees: 0, signal_confidence: 1, exit_reason: 'stop_loss' as const,
  }] } };
}

export function netStopWitness() {
  // Synthetic monotonic trends fix the signal side; one-unit wicks cross the 0.4 ATR stop.
  // The wider allocation caps below make the unchanged 0.5 percent net risk budget binding.
  const markets = [1, -1].map(direction => {
    const series = market(direction === 1 ? 'STOP-LONG/QUOTE' : 'STOP-SHORT/QUOTE', 0, direction);
    return { ...series, candles: series.candles.map((candle, index) => {
      const close = 100 + direction * index * 0.05;
      const open = close - direction * 0.05;
      return { ...candle, open, close, high: Math.max(open, close) + 1, low: Math.min(open, close) - 1 };
    }) };
  });
  const base = config();
  const witnessConfig = { ...base,
    parameters: [{ ...conservative, id: 'net-stop-witness', trend_weight: 1, reversion_weight: 0 }],
    sizing: { ...base.sizing, atr_stop_multiple: 0.4, max_market_allocation_pct: 100, max_gross_exposure_pct: 100 },
  };
  return { markets, base, witnessConfig };
}

export function netTickSizingCase(direction: 'buy' | 'sell', priceTick: number) {
  const { sizing, constraints } = netSizingFixture();
  const open = 100.03;
  const entryPrice = adversePrice(open, priceTick, direction, true);
  const exit = resolveResearchExit({ timestamp: START, open, high: 103, low: 97, close: open, volume: 1000 },
    direction, 1, sizing);
  const exitPrice = adversePrice(exit.exit_price, priceTick, direction, false);
  const expensiveCosts = { ...config().costs, commission_per_trade: 1 };
  const qty = calculateResearchPositionSize(10_000, entryPrice, 1, sizing, 1,
    { ...constraints, quantity_step: 0.1, min_quantity: 0.1, price_tick: priceTick },
    { costs: expensiveCosts, direction, holding_period_ms: 2 * HOUR, stop_reference_price: open });
  return { open, entryPrice, exitPrice, expensiveCosts, qty };
}
