import type { Candle } from '@/types/trading';
import type { BacktestTrade } from '@/types/trading-backtest';
import type { MarketResearchSeries, ResearchDirection, ResearchSizingConfig } from './strategy-research-types.ts';
import type { CostModel } from './strategy-validation-types.ts';

const round = (value: number): number => Number(value.toFixed(10));

export function calculateResearchPositionSize(capital: number, entryPrice: number, atrValue: number,
  config: ResearchSizingConfig, simultaneousMarkets = 1,
  constraints?: MarketResearchSeries['execution_constraints'],
  context?: { costs: CostModel; direction: Exclude<ResearchDirection, 'hold'>;
    holding_period_ms: number; stop_reference_price: number }): number {
  // Research quantities are base units; capital, prices and commission share the
  // quote currency. This does not qualify broker contracts, FX or margin sizing.
  // Missing costs are not a zero-cost assumption. Legacy callers fail closed.
  if (!context || !context.costs || !constraints || !config ||
      !['buy', 'sell'].includes(context.direction)) return 0;
  const costs = context.costs;
  if (![capital, entryPrice, atrValue, context.stop_reference_price, config.risk_per_trade_pct,
    config.atr_stop_multiple, config.max_market_allocation_pct, config.max_gross_exposure_pct,
    constraints.min_quantity, constraints.quantity_step, constraints.price_tick]
    .every(value => Number.isFinite(value) && value > 0) ||
      !Number.isFinite(config.min_notional) || config.min_notional < 0 ||
      !Number.isSafeInteger(simultaneousMarkets) || simultaneousMarkets < 1 ||
      !Number.isSafeInteger(context.holding_period_ms) || context.holding_period_ms < 1 ||
      !Number.isSafeInteger(costs.funding_period_ms) || costs.funding_period_ms < 1 ||
      ![costs.fee_rate, costs.commission_per_trade, costs.spread_bps, costs.slippage_bps,
        costs.liquidity_impact_bps, costs.funding_bps_per_period]
        .every(value => Number.isFinite(value) && value >= 0) || costs.fee_rate >= 1 ||
      constraints.quantity_step < 1e-10 || round(constraints.quantity_step) !== constraints.quantity_step) return 0;
  const riskBudget = capital * Math.min(config.risk_per_trade_pct, 1) / 100;
  const stop = context.stop_reference_price + (context.direction === 'buy' ? -1 : 1) * atrValue * config.atr_stop_multiple;
  const stopPrice = adversePrice(round(stop), constraints.price_tick, context.direction, false);
  const lossPerUnit = context.direction === 'buy' ? entryPrice - stopPrice : stopPrice - entryPrice;
  if (![riskBudget, stopPrice, lossPerUnit].every(value => Number.isFinite(value) && value > 0) ||
      costs.commission_per_trade >= riskBudget) return 0;
  // Same round-trip cost convention as strategy-validation.adjustedTrades.
  // Stop uses only the known entry open/ATR, never the future bar high/low.
  const turnover = entryPrice + stopPrice;
  const costPerUnit = turnover * costs.fee_rate + turnover * costs.spread_bps / 20_000 +
    turnover * costs.slippage_bps / 10_000 + turnover * costs.liquidity_impact_bps / 10_000 +
    entryPrice * costs.funding_bps_per_period / 10_000 * (context.holding_period_ms / costs.funding_period_ms);
  const netLossPerUnit = lossPerUnit + costPerUnit;
  const riskQuantity = (riskBudget - costs.commission_per_trade) / netLossPerUnit;
  const allocationCap = capital * config.max_market_allocation_pct / 100;
  const portfolioCap = capital * config.max_gross_exposure_pct / 100 / Math.max(1, simultaneousMarkets);
  const rawQuantity = Math.min(riskQuantity, allocationCap / entryPrice, portfolioCap / entryPrice);
  let lots = Math.floor(rawQuantity / constraints.quantity_step);
  if (!Number.isFinite(netLossPerUnit) || !Number.isSafeInteger(lots) || lots < 1) return 0;
  // Rounding must never add risk or exposure. One conservative lot reduction
  // handles floating-point boundaries; otherwise refuse rather than oversize.
  for (let attempt = 0; attempt < 2; attempt++, lots--) {
    const quantity = round(lots * constraints.quantity_step);
    const notional = turnover * quantity;
    const cost = notional * costs.fee_rate + costs.commission_per_trade + notional * costs.spread_bps / 20_000 +
      notional * costs.slippage_bps / 10_000 + notional * costs.liquidity_impact_bps / 10_000 +
      entryPrice * quantity * costs.funding_bps_per_period / 10_000 * (context.holding_period_ms / costs.funding_period_ms);
    const netLoss = lossPerUnit * quantity + cost;
    const reportedLoss = round(round(lossPerUnit * quantity) + cost);
    if (quantity > 0 && quantity <= rawQuantity && quantity * entryPrice <= allocationCap &&
        quantity * entryPrice <= portfolioCap && netLoss <= riskBudget && reportedLoss <= riskBudget &&
        quantity >= constraints.min_quantity && quantity * entryPrice >= config.min_notional) return quantity;
  }
  return 0;
}

export function adversePrice(value: number, tick: number, direction: Exclude<ResearchDirection, 'hold'>, entry: boolean): number {
  const adverseUp = entry ? direction === 'buy' : direction === 'sell';
  const units = value / tick;
  return round((adverseUp ? Math.ceil(units - Number.EPSILON) : Math.floor(units + Number.EPSILON)) * tick);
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

  // OHLC does not reveal the intrabar path. Resolve an ambiguous candle
  // against the strategy so the simulation cannot invent an optimistic fill.
  if (stopHit) return { exit_price: round(stop), exit_reason: 'stop_loss' };
  if (targetHit) return { exit_price: round(target), exit_reason: 'take_profit' };
  return { exit_price: candle.close, exit_reason: 'timeout' };
}
