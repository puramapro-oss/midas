// =============================================================================
// MIDAS — Backtest Statistics
// Performance metrics, equity curves, monthly returns
// =============================================================================

import type { BacktestTrade, BacktestSummary, EquityPoint, MonthlyReturn } from '@/types/trading';

export interface BacktestMetrics {
  peakEquity: number;
  maxDrawdown: number;
  maxDrawdownPct: number;
  initialCapital: number;
  maxConsecutiveWins: number;
  maxConsecutiveLosses: number;
  totalFees: number;
}

function requireFinite(values: number[], context: string): void {
  if (!values.every(Number.isFinite)) throw new Error(`Invalid or overflowing backtest ${context}`);
}

// Date-only inputs are UTC; timestamps must include an explicit offset. Do not
// accept the Date parser's normalization of impossible calendar dates.
function tradeDate(value: string): number {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2}))?$/.test(value)) {
    throw new Error('Invalid backtest trade date');
  }
  const day = new Date(value.slice(0, 10) + 'T00:00:00.000Z');
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp) || !Number.isFinite(day.getTime()) || day.toISOString().slice(0, 10) !== value.slice(0, 10)) {
    throw new Error('Invalid backtest trade date');
  }
  return timestamp;
}

function validPoint(point: EquityPoint | undefined): boolean {
  return !!point && Number.isFinite(point.value) && Number.isSafeInteger(point.timestamp) &&
    point.timestamp >= 0 && point.timestamp <= 8_640_000_000_000_000;
}

export function buildSummary(
  trades: BacktestTrade[],
  metrics: BacktestMetrics,
  equityCurve: EquityPoint[] = [],
  periodMs = 86400000,
): BacktestSummary {
  if (!Array.isArray(trades) || !metrics || ![metrics.initialCapital, metrics.peakEquity].every(n => Number.isFinite(n) && n > 0) ||
      ![metrics.maxDrawdown, metrics.maxDrawdownPct, metrics.totalFees].every(n => Number.isFinite(n) && n >= 0) ||
      ![metrics.maxConsecutiveWins, metrics.maxConsecutiveLosses].every(n => Number.isSafeInteger(n) && n >= 0)) {
    throw new Error('Invalid backtest metrics');
  }
  const holdingTimes: number[] = [];
  for (let i = 0; i < trades.length; i++) {
    const trade = trades[i];
    if (!trade || !Number.isFinite(trade.pnl)) throw new Error('Invalid backtest trade P&L');
    const entry = tradeDate(trade.entry_date);
    const exit = tradeDate(trade.exit_date);
    if (exit < entry) throw new Error('Invalid backtest holding period');
    holdingTimes.push((exit - entry) / 3600000);
  }
  const wins = trades.filter((t) => t.pnl > 0);
  const losses = trades.filter((t) => t.pnl < 0);

  const totalPnl = trades.reduce((s, t) => s + t.pnl, 0);
  const totalPnlPct = metrics.initialCapital > 0 ? (totalPnl / metrics.initialCapital) * 100 : 0;

  const avgWin = wins.length > 0 ? wins.reduce((s, t) => s + t.pnl, 0) / wins.length : 0;
  const avgLoss = losses.length > 0 ? losses.reduce((s, t) => s + t.pnl, 0) / losses.length : 0;
  const bestTrade = trades.length > 0 ? trades.reduce((best, t) => Math.max(best, t.pnl), -Infinity) : 0;
  const worstTrade = trades.length > 0 ? trades.reduce((worst, t) => Math.min(worst, t.pnl), Infinity) : 0;

  const grossProfit = wins.reduce((s, t) => s + t.pnl, 0);
  const grossLoss = Math.abs(losses.reduce((s, t) => s + t.pnl, 0));
  requireFinite([totalPnl, totalPnlPct, avgWin, avgLoss, grossProfit, grossLoss], 'P&L aggregates');
  const profitFactor = grossLoss > 0 ? grossProfit / grossLoss : null;

  // Uniform portfolio returns, not trade returns of unequal duration/notional.
  // 365 days describes this continuous crypto simulator; Rf and MAR are assumed
  // zero, not sourced market rates. Square-root annualization assumes no serial
  // correlation (Sharpe 1994), and is disclosed as an approximation.
  const yearMs = 365 * 86400000;
  const validPeriod = Number.isSafeInteger(periodMs) && periodMs > 0;
  let validEquity = validPeriod && Array.isArray(equityCurve) && equityCurve.length >= 2;
  const returns: number[] = [];
  if (validEquity) {
    for (let i = 0; i < equityCurve.length; i++) {
      const point = equityCurve[i];
      if (!validPoint(point) || point.value <= 0 ||
          (i > 0 && point.timestamp - equityCurve[i - 1].timestamp !== periodMs)) {
        validEquity = false;
        break;
      }
      if (i > 0) {
        const value = point.value / equityCurve[i - 1].value - 1;
        if (!Number.isFinite(value)) { validEquity = false; break; }
        returns.push(value);
      }
    }
  }
  const warnings: string[] = ['annualization_assumes_uncorrelated_returns'];
  if (!validEquity) {
    returns.length = 0;
    warnings.push('invalid_or_irregular_equity');
  }
  const scale = validPeriod ? yearMs / periodMs : 0;
  const meanReturn = returns.length > 0 ? returns.reduce((s, r) => s + r, 0) / returns.length : 0;
  const variance =
    returns.length > 1
      ? returns.reduce((s, r) => s + Math.pow(r - meanReturn, 2), 0) / (returns.length - 1)
      : 0;
  const stdDev = Math.sqrt(variance);
  const sharpeRatio = returns.length >= 2 && Number.isFinite(stdDev) && Number.isFinite(meanReturn) && stdDev > 1e-12 ? (meanReturn / stdDev) * Math.sqrt(scale) : null;

  // Downside semi-deviation uses all observations in its denominator, including
  // a single negative return; positive deviations contribute zero.
  const downsideVariance = returns.length > 0
    ? returns.reduce((sum, value) => sum + Math.min(0, value) ** 2, 0) / returns.length : 0;
  const downsideStdDev = Math.sqrt(downsideVariance);
  const sortinoRatio = returns.length >= 2 && Number.isFinite(downsideStdDev) && Number.isFinite(meanReturn) && downsideStdDev > 1e-12 ? (meanReturn / downsideStdDev) * Math.sqrt(scale) : null;

  const avgHoldingTime =
    holdingTimes.length > 0 ? holdingTimes.reduce((s, h) => s + h, 0) / holdingTimes.length : 0;

  const duration = validEquity ? equityCurve.at(-1)!.timestamp - equityCurve[0].timestamp : 0;
  if (duration < 30 * 86400000) warnings.push('short_history_less_than_30_days');
  const finite = (n: number | null) => n !== null && Number.isFinite(n) ? n : null;
  const annualReturn = validEquity && duration > 0
    ? finite(Math.expm1(Math.log(equityCurve.at(-1)!.value / equityCurve[0].value) * yearMs / duration)) : null;
  const calmarRatio = annualReturn !== null && metrics.maxDrawdownPct > 0
    ? finite(annualReturn / (metrics.maxDrawdownPct / 100)) : null;
  const recoveryFactor = metrics.maxDrawdown > 0 ? finite(totalPnl / metrics.maxDrawdown) : null;
  if (finite(sharpeRatio) === null) warnings.push('sharpe_undefined');
  if (finite(sortinoRatio) === null) warnings.push('sortino_undefined');
  if (profitFactor === null) warnings.push('profit_factor_undefined_without_losses');
  else if (!Number.isFinite(profitFactor)) warnings.push('profit_factor_non_finite');

  return {
    total_trades: trades.length,
    winning_trades: wins.length,
    losing_trades: losses.length,
    breakeven_trades: trades.filter(t => t.pnl === 0).length,
    win_rate: trades.length > 0 ? (wins.length / trades.length) * 100 : 0,
    total_pnl: totalPnl,
    total_pnl_pct: totalPnlPct,
    max_drawdown: metrics.maxDrawdown,
    max_drawdown_pct: metrics.maxDrawdownPct,
    sharpe_ratio: finite(sharpeRatio),
    sortino_ratio: finite(sortinoRatio),
    profit_factor: finite(profitFactor),
    avg_win: avgWin,
    avg_loss: avgLoss,
    best_trade: bestTrade,
    worst_trade: worstTrade,
    avg_holding_time_hours: avgHoldingTime,
    max_consecutive_wins: metrics.maxConsecutiveWins,
    max_consecutive_losses: metrics.maxConsecutiveLosses,
    total_fees: metrics.totalFees,
    calmar_ratio: calmarRatio,
    recovery_factor: recoveryFactor,
    annualized_return_pct: annualReturn === null ? null : finite(annualReturn * 100),
    metric_basis: { returns: 'portfolio_equity_per_bar', period_ms: validPeriod ? periodMs : 0,
      periods_per_year: scale, sample_count: returns.length, risk_free_rate_annual: 0,
      minimum_acceptable_return_annual: 0, annualization: 'sqrt_time_assumes_uncorrelated_returns' },
    metric_warnings: warnings,
  };
}

export function buildDrawdownCurve(equityCurve: EquityPoint[]): EquityPoint[] {
  if (!Array.isArray(equityCurve)) throw new Error('Invalid backtest equity curve');
  let previous = -1;
  let peak = 0;
  const result: EquityPoint[] = [];
  for (let i = 0; i < equityCurve.length; i++) {
    const point = equityCurve[i];
    if (!validPoint(point) || point.timestamp <= previous) throw new Error('Invalid backtest equity point');
    previous = point.timestamp;
    if (point.value > peak) peak = point.value;
    const drawdown = peak > 0 ? ((peak - point.value) / peak) * 100 : 0;
    requireFinite([drawdown], 'drawdown');
    result.push({ timestamp: point.timestamp, value: drawdown });
  }
  return result;
}

export function buildMonthlyReturns(trades: BacktestTrade[], initialCapital: number): MonthlyReturn[] {
  if (!Array.isArray(trades) || !Number.isFinite(initialCapital) || initialCapital <= 0) throw new Error('Invalid backtest monthly inputs');
  const monthlyMap = new Map<
    string,
    { pnl: number; trades: number; wins: number }
  >();

  for (let i = 0; i < trades.length; i++) {
    const trade = trades[i];
    if (!trade || !Number.isFinite(trade.pnl)) throw new Error('Invalid backtest trade P&L');
    const month = new Date(tradeDate(trade.exit_date)).toISOString().slice(0, 7);
    const existing = monthlyMap.get(month) ?? { pnl: 0, trades: 0, wins: 0 };
    existing.pnl += trade.pnl;
    requireFinite([existing.pnl], 'monthly P&L');
    existing.trades += 1;
    if (trade.pnl > 0) existing.wins += 1;
    monthlyMap.set(month, existing);
  }

  let openingCapital = initialCapital;
  return Array.from(monthlyMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, data]) => {
      const percentage = openingCapital > 0 ? data.pnl / openingCapital * 100 : 0;
      openingCapital += data.pnl;
      requireFinite([percentage, openingCapital], 'monthly return');
      return { month, pnl: data.pnl, pnl_pct: percentage, trades: data.trades,
        win_rate: data.trades > 0 ? (data.wins / data.trades) * 100 : 0 };
    });
}
