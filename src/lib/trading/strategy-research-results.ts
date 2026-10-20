import type { BacktestResult, BacktestSummary, BacktestTrade, EquityPoint } from '@/types/trading-backtest';
import type { ChronologicalResearchConfig, MarketResearchSeries, StrategyParameterSet } from './strategy-research-types.ts';

const round = (value: number): number => Number(value.toFixed(10));
const mean = (values: number[]): number => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;

function summaryFor(trades: BacktestTrade[], equityCurve: EquityPoint[], initialCapital: number, period: number): BacktestSummary {
  const wins = trades.filter(trade => trade.pnl > 0); const losses = trades.filter(trade => trade.pnl < 0);
  let peak = initialCapital; let maxDrawdown = 0; let maxDrawdownPct = 0;
  for (const point of equityCurve) {
    peak = Math.max(peak, point.value); maxDrawdown = Math.max(maxDrawdown, peak - point.value);
    maxDrawdownPct = Math.max(maxDrawdownPct, peak > 0 ? (peak - point.value) / peak * 100 : 100);
  }
  const totalPnl = trades.reduce((sum, trade) => sum + trade.pnl, 0);
  return { total_trades: trades.length, winning_trades: wins.length, losing_trades: losses.length,
    breakeven_trades: trades.length - wins.length - losses.length, win_rate: trades.length ? wins.length / trades.length * 100 : null,
    total_pnl: round(totalPnl), total_pnl_pct: round(totalPnl / initialCapital * 100), max_drawdown: round(maxDrawdown),
    max_drawdown_pct: round(maxDrawdownPct), sharpe_ratio: null, sortino_ratio: null,
    profit_factor: losses.length ? round(wins.reduce((sum, trade) => sum + trade.pnl, 0) / Math.abs(losses.reduce((sum, trade) => sum + trade.pnl, 0))) : null,
    avg_win: round(mean(wins.map(trade => trade.pnl))), avg_loss: round(mean(losses.map(trade => trade.pnl))),
    best_trade: trades.length ? Math.max(...trades.map(trade => trade.pnl)) : 0,
    worst_trade: trades.length ? Math.min(...trades.map(trade => trade.pnl)) : 0,
    avg_holding_time_hours: trades.length ? period / 3_600_000 : 0, max_consecutive_wins: 0, max_consecutive_losses: 0,
    total_fees: 0, calmar_ratio: null, recovery_factor: null, annualized_return_pct: null,
    metric_basis: { returns: 'portfolio_equity_per_bar', period_ms: period, periods_per_year: 365.25 * 24 * 3_600_000 / period,
      sample_count: Math.max(0, equityCurve.length - 1), risk_free_rate_annual: 0, minimum_acceptable_return_annual: 0,
      annualization: 'sqrt_time_assumes_uncorrelated_returns' }, metric_warnings: ['gross_zero_cost_research_run'] };
}

export function resultFor(market: MarketResearchSeries, trades: BacktestTrade[], config: ChronologicalResearchConfig,
  parameters: StrategyParameterSet, start: number, end: number, period: number): BacktestResult {
  let equity = config.initial_capital;
  const pnlByExit = new Map(trades.map(trade => [Date.parse(trade.exit_date), trade.pnl]));
  const equityCurve: EquityPoint[] = [{ timestamp: market.candles[start]!.timestamp, value: config.initial_capital }];
  for (const candle of market.candles.slice(start, end)) {
    const timestamp = candle.timestamp + period;
    equity += pnlByExit.get(timestamp) ?? 0;
    equityCurve.push({ timestamp, value: round(equity) });
  }
  const summary = summaryFor(trades, equityCurve, config.initial_capital, period);
  let peak = config.initial_capital;
  const drawdown = equityCurve.map(point => { peak = Math.max(peak, point.value); return { timestamp: point.timestamp, value: round(peak - point.value) }; });
  return { config: { symbol: market.market, timeframe: config.timeframe, strategy: `t05-${parameters.id}`,
    start_date: new Date(market.candles[start]!.timestamp).toISOString(), end_date: new Date(market.candles[end - 1]!.timestamp + period).toISOString(),
    initial_capital: config.initial_capital, leverage: 1, fee_rate: 0, slippage_pct: 0, take_profit_pct: 1,
    stop_loss_pct: 1, trailing_stop: false, trailing_stop_pct: 0, max_concurrent_positions: 1,
    use_ai_signals: false, custom_params: { ...parameters } }, summary, trades, equity_curve: equityCurve,
    drawdown_curve: drawdown, monthly_returns: [] };
}
