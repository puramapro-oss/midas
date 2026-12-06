// =============================================================================
// MIDAS — Backtest Engine
// Simulate trading strategies on historical candle data
// =============================================================================

import type { Candle } from '@/types/trading';
import { CANDLE_INTERVAL_MS, type CandleInterval } from '../exchange/candle-contract.ts';
import { backtestWarmup } from './backtest-contract.ts';
import { capitalCandle, prepareCapitalExecution, type CapitalBidAskResearchExecution } from './backtest-capital-quotes.ts';
import type {
  BacktestConfig,
  BacktestResult,
  EquityPoint,
} from '@/types/trading';
import type { BaseStrategy, StrategySignal } from './strategies/base-strategy';
import {
  type ActivePosition,
  type BacktestResearchRiskContext,
  validBacktestRiskContext,
  type PositionState,
  openTrade,
  checkPositionClose,
  closeTrade,
  calculateEquity,
} from './backtest-position.ts';
import {
  type BacktestMetrics,
  buildSummary,
  buildDrawdownCurve,
  buildMonthlyReturns,
} from './backtest-stats.ts';

interface BacktestState extends PositionState {
  initialCapital: number;
  equityCurve: EquityPoint[];
  peakEquity: number;
  maxDrawdown: number;
  maxDrawdownPct: number;
}

export async function runBacktest(
  config: BacktestConfig,
  candles: Candle[],
  strategy: BaseStrategy,
  riskContext?: BacktestResearchRiskContext,
  execution?: CapitalBidAskResearchExecution
): Promise<BacktestResult> {
  if (execution !== undefined) {
    // One coherent snapshot before any await; generic callers keep their contract.
    ({ config, candles, riskContext, execution } = structuredClone({ config, candles, riskContext, execution }));
  }
  config = { ...config, custom_params: { ...config.custom_params } };
  const researchRisk = riskContext === undefined ? undefined : structuredClone(riskContext);
  if (!validBacktestRiskContext(researchRisk, config)) throw new Error('Invalid or unsupported NET research risk context');
  const step = CANDLE_INTERVAL_MS[config.timeframe as CandleInterval];
  if (!Object.hasOwn(CANDLE_INTERVAL_MS, config.timeframe) || !step || !Number.isFinite(config.initial_capital) || config.initial_capital <= 0 ||
      !Number.isFinite(config.fee_rate) || config.fee_rate < 0 || config.fee_rate >= 1 ||
      !Number.isFinite(config.slippage_pct) || config.slippage_pct < 0 || config.slippage_pct >= 100 ||
      (config.leverage !== undefined && config.leverage !== 1) ||
      (config.max_concurrent_positions !== undefined && config.max_concurrent_positions !== 1) || config.use_ai_signals ||
      (config.stop_loss_pct !== undefined && (!Number.isFinite(config.stop_loss_pct) || config.stop_loss_pct <= 0 || config.stop_loss_pct >= 100)) ||
      (config.take_profit_pct !== undefined && (!Number.isFinite(config.take_profit_pct) || config.take_profit_pct <= 0 || config.take_profit_pct >= 100)) ||
      (config.trailing_stop && (!Number.isFinite(config.trailing_stop_pct) || config.trailing_stop_pct <= 0 || config.trailing_stop_pct >= 100))) {
    throw new Error('Invalid or unsupported backtest configuration');
  }
  const now = Date.now();
  if (!Array.isArray(candles) || !Number.isSafeInteger(now) || now <= 0) {
    throw new Error('Invalid or incomplete backtest candles');
  }
  const validated: Candle[] = [];
  for (let i = 0; i < candles.length; i++) {
    if (!Object.hasOwn(candles, i) || !candles[i] || typeof candles[i] !== 'object') {
      throw new Error('Invalid or incomplete backtest candles');
    }
    const { timestamp, open, high, low, close, volume } = candles[i];
    const bar = { timestamp, open, high, low, close, volume };
    if (!Number.isSafeInteger(bar.timestamp) || bar.timestamp <= 0 ||
        !Number.isSafeInteger(bar.timestamp + step) || bar.timestamp + step > now ||
        !Number.isFinite(new Date(bar.timestamp + step).getTime()) ||
        ![bar.open, bar.high, bar.low, bar.close].every(v => Number.isFinite(v) && v > 0) ||
        !Number.isFinite(bar.volume) || bar.volume < 0 || bar.high < Math.max(bar.open, bar.close, bar.low) ||
        bar.low > Math.min(bar.open, bar.close, bar.high) || (i > 0 && bar.timestamp - validated[i - 1].timestamp !== step)) {
      throw new Error('Invalid or incomplete backtest candles');
    }
    validated.push(Object.freeze(bar));
  }
  candles = validated;
  const capitalExecution = prepareCapitalExecution(config, candles, execution, researchRisk !== undefined);
  if (candles.length < backtestWarmup(config.strategy) + 2) throw new Error('Insufficient backtest history');

  const state: BacktestState = {
    capital: config.initial_capital,
    initialCapital: config.initial_capital,
    position: null,
    trades: [],
    equityCurve: [{ timestamp: candles[0]?.timestamp ?? 0, value: config.initial_capital }],
    peakEquity: config.initial_capital,
    maxDrawdown: 0,
    maxDrawdownPct: 0,
    consecutiveWins: 0,
    consecutiveLosses: 0,
    maxConsecutiveWins: 0,
    maxConsecutiveLosses: 0,
    totalFees: 0,
  };

  const warmupPeriod = backtestWarmup(config.strategy);

  // Equity observations are at candle CLOSE, with a starting value at the first open.
  for (const candle of candles.slice(0, warmupPeriod)) state.equityCurve.push({ timestamp: candle.timestamp + step, value: state.capital });
  const plannedStops: Array<{ entry_date: string; side: 'buy' | 'sell'; quantity: number;
    planned_net_loss: number; risk_budget: number }> = [];
  let pendingSignal: StrategySignal | null = null;
  let lastDcaIndex: number | undefined;
  for (let i = warmupPeriod; i < candles.length; i++) {
    const currentCandle = candles[i];
    if (!currentCandle) continue;

    const candleSlice = candles.slice(0, i + 1).map(c => Object.freeze({ ...c }));

    // A signal calculated from a completed candle becomes executable only on
    // the following opening, whose price was not known when it was calculated.
    if (!state.position && pendingSignal) {
      openTrade(state, pendingSignal, { ...currentCandle, close: currentCandle.open }, config, researchRisk, capitalExecution);
      if (state.position && researchRisk) {
        const pos = state.position as NonNullable<PositionState['position']>;
        const exit = pos.stopLoss * (1 + config.slippage_pct / 100 * (pos.side === 'buy' ? -1 : 1));
        plannedStops.push({ entry_date: pos.entryDate, side: pos.side, quantity: pos.quantity,
          planned_net_loss: Math.abs(pos.entryPrice - exit) * pos.quantity + pos.entryFee + pos.quantity * exit * config.fee_rate,
          risk_budget: (state.capital + pos.entryFee) * researchRisk.risk_per_trade_pct / 100 });
      }
      if (state.position && config.strategy === 'dca') lastDcaIndex = i;
    }
    pendingSignal = null;

    if (state.position) {
      const liquidating = capitalCandle(capitalExecution, currentCandle, state.position.side);
      const closeResult = checkPositionClose(state.position, liquidating, config);
      if (closeResult) {
        closeTrade(state, closeResult.exitPrice, closeResult.reason, { ...currentCandle, timestamp: currentCandle.timestamp + step }, config);
      }
    }

    if (!state.position && i + 1 < candles.length) {
      try {
        const signal = await strategy.analyze(candleSlice, { last_dca_candle_index: lastDcaIndex });
        if (!signal || typeof signal !== 'object' || !['hold', 'buy', 'sell'].includes(signal.action) || !Number.isFinite(signal.confidence) || signal.confidence < 0 || signal.confidence > 1) throw new Error('Invalid strategy signal');
        if (signal.action !== 'hold' && (![signal.entry_price, signal.stop_loss, signal.take_profit].every(value => Number.isFinite(value) && value > 0))) throw new Error('Invalid strategy prices');
        if (signal.action !== 'hold' && signal.confidence >= 0.4) {
          pendingSignal = capitalExecution ? { ...signal } : signal;
        }
      } catch {
        throw new Error('Strategy analysis failed; incomplete backtest discarded');
      }
    }

    const equity = calculateEquity(state, state.position
      ? capitalCandle(capitalExecution, currentCandle, state.position.side) : currentCandle);
    if (!Number.isFinite(equity)) throw new Error('Backtest equity outside finite bounds');
    state.equityCurve.push({ timestamp: currentCandle.timestamp + step, value: equity });


  }

  if (state.position && candles.length > 0) {
    const lastCandle = candles[candles.length - 1];
    if (lastCandle) {
      const liquidating = capitalCandle(capitalExecution, lastCandle, state.position.side);
      closeTrade(state, liquidating.close, 'timeout', { ...lastCandle, timestamp: lastCandle.timestamp + step }, config);
      // The final chart point must include forced-close fees and slippage.
      state.equityCurve[state.equityCurve.length - 1] = { timestamp: lastCandle.timestamp + step, value: state.capital };

    }
  }

  // Recompute from the retained curve: the final marked value has been replaced
  // by liquidation, so it MUST NOT remain a hidden peak in the summary.
  for (const point of state.equityCurve) {
    state.peakEquity = Math.max(state.peakEquity, point.value);
    const drawdown = state.peakEquity - point.value;
    state.maxDrawdown = Math.max(state.maxDrawdown, drawdown);
    state.maxDrawdownPct = Math.max(state.maxDrawdownPct, drawdown / state.peakEquity * 100);
  }
  const metrics: BacktestMetrics = {
    peakEquity: state.peakEquity,
    maxDrawdown: state.maxDrawdown,
    maxDrawdownPct: state.maxDrawdownPct,
    initialCapital: state.initialCapital,
    maxConsecutiveWins: state.maxConsecutiveWins,
    maxConsecutiveLosses: state.maxConsecutiveLosses,
    totalFees: state.totalFees,
  };

  return {
    config: { ...config, custom_params: { ...config.custom_params,
      ...(capitalExecution ? { research_capital_execution: capitalExecution.report } : {}),
      research_risk_status: researchRisk === undefined ? 'NOT_NET_QUALIFIED' : 'MODELED_NET_STOP_ONLY',
      // Full provenance must also be pinned in the operator's result manifest.
      research_risk_context: researchRisk === undefined ? null : structuredClone(researchRisk),
      research_planned_stops: plannedStops,
      research_gap_risk: 'REALIZED_GAP_LOSS_MAY_EXCEED_PLANNED_STOP_BUDGET',
    } },
    summary: buildSummary(state.trades, metrics, state.equityCurve, step),
    trades: state.trades,
    equity_curve: state.equityCurve,
    drawdown_curve: buildDrawdownCurve(state.equityCurve),
    monthly_returns: buildMonthlyReturns(state.trades, state.initialCapital),
  };
}

export type { ActivePosition };
