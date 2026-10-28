import type { Candle } from '@/types/trading';
import type { BacktestTrade } from '@/types/trading-backtest';
import type { MarketResearchSeries, ResearchDirection, ResearchSizingConfig } from './strategy-research-types.ts';

const round = (value: number): number => Number(value.toFixed(10));

export function calculateResearchPositionSize(capital: number, entryPrice: number, atrValue: number,
  config: ResearchSizingConfig, simultaneousMarkets = 1,
  constraints: MarketResearchSeries['execution_constraints'] = { min_quantity: 1e-10, quantity_step: 1e-10, price_tick: 1e-10 }): number {
  if (![capital, entryPrice, atrValue].every(value => Number.isFinite(value) && value > 0)) return 0;
  const riskBudget = capital * config.risk_per_trade_pct / 100;
  const riskQuantity = riskBudget / (atrValue * config.atr_stop_multiple);
  const allocationCap = capital * config.max_market_allocation_pct / 100;
  const portfolioCap = capital * config.max_gross_exposure_pct / 100 / Math.max(1, simultaneousMarkets);
  const rawQuantity = Math.min(riskQuantity, allocationCap / entryPrice, portfolioCap / entryPrice);
  const quantity = Math.floor((rawQuantity + Number.EPSILON) / constraints.quantity_step) * constraints.quantity_step;
  return quantity >= constraints.min_quantity && quantity * entryPrice >= config.min_notional ? round(quantity) : 0;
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
