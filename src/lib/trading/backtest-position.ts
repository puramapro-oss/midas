// =============================================================================
// MIDAS — Backtest Position Management
// Position opening, closing, and stop-loss checks
// =============================================================================

import type { Candle, BacktestConfig, BacktestTrade } from '@/types/trading';
import type { StrategySignal } from './strategies/base-strategy';
import { calculateResearchPositionSize } from './strategy-research-execution.ts';
import type { CostModel } from './strategy-validation-types.ts';
import type { MarketResearchSeries } from './strategy-research-types.ts';
import { capitalOpeningPrice, type PreparedCapitalExecution } from './backtest-capital-quotes.ts';

// Research base/quote arithmetic only; this context grants no broker authority.
export interface BacktestResearchRiskContext {
  model: 'base_quote_research';
  symbol: string;
  risk_per_trade_pct: number;
  holding_period_ms: number;
  min_notional: number;
  costs: CostModel;
  execution_constraints: MarketResearchSeries['execution_constraints'];
  units: { base: string; quote: string; capital_currency: string;
    commission_currency: string; quantity: 'base'; price: 'quote_per_base' };
  provenance: { kind: 'synthetic' | 'documented'; costs: string; units: string;
    constraints: string; slippage: string };
}

export function validBacktestRiskContext(context: BacktestResearchRiskContext | undefined, config: BacktestConfig): boolean {
  if (context === undefined) return true; // Legacy path remains NOT_NET_QUALIFIED.
  if (!context || context.model !== 'base_quote_research' || context.symbol !== config.symbol ||
      !context.costs || !context.units || !context.provenance || !context.execution_constraints) return false;
  if ((config.leverage !== undefined && config.leverage !== 1) || config.use_ai_signals ||
      (config.max_concurrent_positions !== undefined && config.max_concurrent_positions !== 1)) return false;
  const { costs, units, provenance, execution_constraints: limits } = context;
  const known = (value: unknown): boolean => typeof value === 'string' && value.trim().length > 0 &&
    !/^(unknown|undefined|null|n\/a)$/i.test(value.trim());
  return Number.isFinite(context.risk_per_trade_pct) && context.risk_per_trade_pct > 0 && context.risk_per_trade_pct <= 1 &&
    Number.isSafeInteger(context.holding_period_ms) && context.holding_period_ms > 0 &&
    Number.isSafeInteger(costs.funding_period_ms) && costs.funding_period_ms > 0 &&
    Number.isFinite(context.min_notional) && context.min_notional >= 0 &&
    [limits.min_quantity, limits.quantity_step, limits.price_tick].every(v => Number.isFinite(v) && v > 0) &&
    limits.quantity_step >= 1e-10 && Number(limits.quantity_step.toFixed(10)) === limits.quantity_step &&
    Number.isFinite(costs.fee_rate) && costs.fee_rate >= 0 && costs.fee_rate < 1 && costs.fee_rate === config.fee_rate &&
    Number.isFinite(costs.commission_per_trade) && costs.commission_per_trade >= 0 &&
    [costs.spread_bps, costs.slippage_bps, costs.liquidity_impact_bps, costs.funding_bps_per_period].every(v => v === 0) &&
    Number.isFinite(config.slippage_pct) && config.slippage_pct >= 0 && config.slippage_pct < 100 &&
    [units.base, units.quote, units.capital_currency, units.commission_currency].every(known) && units.base !== units.quote &&
    units.capital_currency === units.quote && units.commission_currency === units.quote &&
    units.quantity === 'base' && units.price === 'quote_per_base' &&
    ['synthetic', 'documented'].includes(provenance.kind) &&
    [provenance.costs, provenance.units, provenance.constraints, provenance.slippage].every(known);
}

function netBacktestQuantity(capital: number, entry: number, stop: number, side: 'buy' | 'sell',
  config: BacktestConfig, context: BacktestResearchRiskContext): number {
  const exit = stop * (1 + config.slippage_pct / 100 * (side === 'buy' ? -1 : 1));
  const lossPerUnit = side === 'buy' ? entry - exit : exit - entry;
  if (![exit, lossPerUnit].every(v => Number.isFinite(v) && v > 0)) return 0;
  const { costs, execution_constraints: limits } = context;
  // Distance is the configured stop including exit slippage, not a new ATR signal.
  const bound = calculateResearchPositionSize(capital, entry, lossPerUnit, {
    risk_per_trade_pct: context.risk_per_trade_pct, atr_stop_multiple: 1, atr_take_profit_multiple: 1,
    max_market_allocation_pct: 100, max_gross_exposure_pct: 100, min_notional: context.min_notional,
  }, 1, limits, { costs, direction: side, holding_period_ms: context.holding_period_ms, stop_reference_price: entry });
  const cashBound = (capital - costs.commission_per_trade) / (entry * (1 + config.fee_rate));
  let lots = Math.floor(Math.min(bound, cashBound) / limits.quantity_step);
  if (!Number.isSafeInteger(lots) || lots < 1) return 0;
  for (let attempt = 0; attempt < 2; attempt++, lots--) {
    const quantity = Number((lots * limits.quantity_step).toFixed(10));
    const entryFee = quantity * entry * config.fee_rate + costs.commission_per_trade;
    const exitFee = quantity * exit * config.fee_rate;
    const netLoss = lossPerUnit * quantity + entryFee + exitFee;
    const reportedLoss = Number(netLoss.toFixed(10));
    if ([quantity, entryFee, exitFee, netLoss, reportedLoss].every(Number.isFinite) &&
        quantity > 0 && quantity <= bound && quantity >= limits.min_quantity &&
        quantity * entry >= context.min_notional && quantity * entry + entryFee <= capital &&
        netLoss <= capital * context.risk_per_trade_pct / 100 && reportedLoss <= capital * context.risk_per_trade_pct / 100) return quantity;
  }
  return 0;
}

export interface ActivePosition {
  side: 'buy' | 'sell';
  entryPrice: number;
  quantity: number;
  entryFee: number;
  stopLoss: number;
  takeProfit: number;
  trailingStopHighest: number;
  trailingStopLowest: number;
  entryDate: string;
  confidence: number;
}

export interface PositionState {
  capital: number;
  position: ActivePosition | null;
  trades: BacktestTrade[];
  totalFees: number;
  consecutiveWins: number;
  consecutiveLosses: number;
  maxConsecutiveWins: number;
  maxConsecutiveLosses: number;
}

export function openTrade(
  state: PositionState,
  signal: StrategySignal,
  candle: Candle,
  config: BacktestConfig,
  riskContext?: BacktestResearchRiskContext,
  execution?: PreparedCapitalExecution
): void {
  if (!validBacktestRiskContext(riskContext, config) || (execution !== undefined && riskContext === undefined)) return;
  if (state.position || (signal.action !== 'buy' && signal.action !== 'sell') ||
      !Number.isFinite(state.capital) || state.capital <= 0 ||
      !Number.isFinite(config.fee_rate) || config.fee_rate < 0 || config.fee_rate >= 1 ||
      !Number.isFinite(config.slippage_pct) || config.slippage_pct < 0 || config.slippage_pct >= 100 ||
      !Number.isFinite(candle.timestamp) || !Number.isFinite(new Date(candle.timestamp).getTime()) ||
      !Number.isFinite(candle.close) || candle.close <= 0 ||
      !Number.isFinite(signal.stop_loss) || signal.stop_loss <= 0 ||
      !Number.isFinite(signal.take_profit) || signal.take_profit <= 0) return;
  const quoteOpen = capitalOpeningPrice(execution, candle, signal.action, config);
  const entryPrice = quoteOpen * (1 + config.slippage_pct / 100 * (signal.action === 'buy' ? 1 : -1));
  const direction = signal.action === 'buy' ? 1 : -1;
  const stopLoss = config.stop_loss_pct === undefined ? signal.stop_loss : entryPrice * (1 - direction * config.stop_loss_pct / 100);
  const takeProfit = config.take_profit_pct === undefined ? signal.take_profit : entryPrice * (1 + direction * config.take_profit_pct / 100);
  if (![stopLoss, takeProfit].every(value => Number.isFinite(value) && value > 0)) return;
  if (signal.action === 'buy'
    ? !(stopLoss < entryPrice && takeProfit > entryPrice)
    : !(stopLoss > entryPrice && takeProfit < entryPrice)) return;
  const riskPerTrade = state.capital * 0.02;
  const priceDiff = Math.abs(entryPrice - stopLoss);

  if (priceDiff === 0) return;

  const quantity = riskContext === undefined
    ? Math.min(riskPerTrade / priceDiff, state.capital / (entryPrice * (1 + config.fee_rate)))
    : netBacktestQuantity(state.capital, entryPrice, stopLoss, signal.action, config, riskContext);
  // One fixed round-trip commission is debited at entry, never charged twice.
  const fee = quantity * entryPrice * config.fee_rate + (riskContext?.costs.commission_per_trade ?? 0);

  if (!Number.isFinite(quantity) || !Number.isFinite(fee) || quantity <= 0 || quantity * entryPrice + fee > state.capital * (1 + 1e-12)) return;

  if (!Number.isFinite(state.totalFees + fee)) throw new Error('Backtest fees outside finite bounds');
  state.capital -= fee;
  state.totalFees += fee;

  state.position = {
    side: signal.action === 'buy' ? 'buy' : 'sell',
    entryPrice,
    quantity,
    entryFee: fee,
    stopLoss,
    takeProfit,
    trailingStopHighest: entryPrice,
    trailingStopLowest: entryPrice,
    entryDate: new Date(candle.timestamp).toISOString(),
    confidence: signal.confidence,
  };
}

export function checkPositionClose(
  position: ActivePosition,
  candle: Candle,
  config: BacktestConfig
): { exitPrice: number; reason: BacktestTrade['exit_reason'] } | null {
  const trailing = config.trailing_stop && config.trailing_stop_pct > 0;
  const long = position.side === 'buy';
  const trailLevel = long
    ? position.trailingStopHighest * (1 - config.trailing_stop_pct / 100)
    : position.trailingStopLowest * (1 + config.trailing_stop_pct / 100);
  const useTrailing = trailing && (long
    ? trailLevel > Math.max(position.entryPrice, position.stopLoss)
    : trailLevel < Math.min(position.entryPrice, position.stopLoss));
  const stop = useTrailing ? trailLevel : position.stopLoss;
  const reason = useTrailing ? 'trailing_stop' : 'stop_loss';

  // Opening is observed before the intrabar range. Favorable target gaps use
  // the limit price conservatively; adverse stop gaps use the actual opening.
  if (long ? candle.open <= stop : candle.open >= stop) return { exitPrice: candle.open, reason };
  if (long ? candle.open >= position.takeProfit : candle.open <= position.takeProfit)
    return { exitPrice: position.takeProfit, reason: 'take_profit' };
  // Unknown intrabar order: stop before target. Only a previously known
  // trailing level can execute; this bar's extremes update the following bar.
  if (long ? candle.low <= stop : candle.high >= stop) return { exitPrice: stop, reason };
  if (long ? candle.high >= position.takeProfit : candle.low <= position.takeProfit)
    return { exitPrice: position.takeProfit, reason: 'take_profit' };
  if (trailing) {
    position.trailingStopHighest = Math.max(position.trailingStopHighest, candle.high);
    position.trailingStopLowest = Math.min(position.trailingStopLowest, candle.low);
  }

  return null;
}

export function closeTrade(
  state: PositionState,
  exitPrice: number,
  reason: BacktestTrade['exit_reason'],
  candle: Candle,
  config: BacktestConfig
): void {
  if (!state.position) return;

  const pos = state.position;
  const slippageAdjusted = exitPrice * (1 + config.slippage_pct / 100 * (pos.side === 'buy' ? -1 : 1));
  if (!Number.isFinite(config.slippage_pct) || config.slippage_pct < 0 || config.slippage_pct >= 100 ||
      !Number.isFinite(slippageAdjusted) || slippageAdjusted <= 0 ||
      !Number.isFinite(candle.timestamp) || !Number.isFinite(new Date(candle.timestamp).getTime()) ||
      !Number.isFinite(Date.parse(pos.entryDate)) || candle.timestamp < Date.parse(pos.entryDate) ||
      !Number.isFinite(config.fee_rate) || config.fee_rate < 0 || config.fee_rate >= 1) {
    throw new Error('Invalid backtest closing price, date or fees');
  }
  const fee = pos.quantity * slippageAdjusted * config.fee_rate;

  const rawPnl =
    pos.side === 'buy'
      ? (slippageAdjusted - pos.entryPrice) * pos.quantity
      : (pos.entryPrice - slippageAdjusted) * pos.quantity;

  const netPnl = rawPnl - pos.entryFee - fee;
  const pnlPct = (netPnl / (pos.entryPrice * pos.quantity)) * 100;

  if (![fee, rawPnl, netPnl, pnlPct, pos.entryFee + fee, state.capital + rawPnl - fee, state.totalFees + fee].every(Number.isFinite)) {
    throw new Error('Backtest closing arithmetic outside finite bounds');
  }
  // Capital already includes the principal; the entry fee was debited on open.
  state.capital += rawPnl - fee;
  state.totalFees += fee;

  if (netPnl > 0) {
    state.consecutiveWins++;
    state.consecutiveLosses = 0;
    state.maxConsecutiveWins = Math.max(state.maxConsecutiveWins, state.consecutiveWins);
  } else if (netPnl < 0) {
    state.consecutiveLosses++;
    state.consecutiveWins = 0;
    state.maxConsecutiveLosses = Math.max(state.maxConsecutiveLosses, state.consecutiveLosses);
  } else {
    state.consecutiveWins = 0;
    state.consecutiveLosses = 0;
  }

  state.trades.push({
    entry_date: pos.entryDate,
    exit_date: new Date(candle.timestamp).toISOString(),
    side: pos.side,
    entry_price: pos.entryPrice,
    exit_price: slippageAdjusted,
    quantity: pos.quantity,
    pnl: netPnl,
    pnl_pct: pnlPct,
    fees: pos.entryFee + fee,
    signal_confidence: pos.confidence,
    exit_reason: reason,
  });

  state.position = null;
}

export function calculateEquity(
  state: { capital: number; position: ActivePosition | null },
  candle: Candle
): number {
  if (!state.position) return state.capital;

  const pos = state.position;
  const unrealizedPnl =
    pos.side === 'buy'
      ? (candle.close - pos.entryPrice) * pos.quantity
      : (pos.entryPrice - candle.close) * pos.quantity;

  return state.capital + unrealizedPnl;
}
