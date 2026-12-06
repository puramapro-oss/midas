import type { BacktestResult } from '@/types/trading';
import { historicalWindow, type CandleInterval } from '../exchange/candle-contract.ts';
import { backtestWarmup, boundedBacktestRetryAfter } from './backtest-contract.ts';
import { retryAfterMs } from '../data/read-transport.ts';
export interface BacktestRequest {
  pair: string; strategy: string; timeframe: string; capital: number;
  startDate: string; endDate: string; stopLossPct: number; takeProfitPct: number;
}
export interface BacktestReply {
  result: BacktestResult;
  currency: 'USDT';
  pnl_basis: 'net';
  assumptions: { execution: 'next_bar_open'; intrabar: 'stop_before_target'; fees: 'simulated'; slippage: 'fixed_percentage'; finalPosition: 'forced_closed'; valuation: 'bar_close'; monthlyReturns: 'realized_cash_without_empty_months' };
  market_data_source: string;
  coverage: { complete: true; first_open_time: number; end_exclusive: number; candles: number; warmup_candles: number };
}

export class BacktestRequestError extends Error {
  readonly code: string;
  readonly status: number;
  readonly retryAfterMs?: number;
  constructor(message: string, code: string, status: number, retryAfterMs?: number) {
    super(message);
    this.name = 'BacktestRequestError';
    this.code = code;
    this.status = status;
    this.retryAfterMs = retryAfterMs;
  }
}

export async function requestBacktest(request: BacktestRequest, signal?: AbortSignal): Promise<BacktestReply> {
  // Keep the submitted parameters even if the caller reuses its mutable object.
  request = { ...request };
  signal?.throwIfAborted();
  const { response, body } = await new Promise<{ response: Response; body: unknown }>((resolve, reject) => {
    const cleanup = () => signal?.removeEventListener('abort', abort);
    const abort = () => { cleanup(); reject(signal?.reason); };
    signal?.addEventListener('abort', abort, { once: true });
    // Race the entire read, including JSON, against cancellation. Some transports
    // finish after abort; their late resolution must not hold the form or replace B.
    const read = async () => {
      const response = await fetch('/api/backtest/run', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request), signal });
      signal?.throwIfAborted();
      const body: unknown = await response.json().catch(() => null);
      signal?.throwIfAborted();
      return { response, body };
    };
    void read().then(value => { cleanup(); resolve(value); }, () => {
      cleanup();
      reject(signal?.aborted ? signal.reason : new BacktestRequestError('Simulation inaccessible', 'BACKTEST_NETWORK_ERROR', 0));
    });
  });
  signal?.throwIfAborted();
  // JSON is untrusted. Its complete shape is validated below before returning.
  const payload = body as BacktestReply & { error?: string; code?: string; retry_after_ms?: number } | null;
  if (!response.ok) {
    const header = response.headers.get('retry-after');
    const parsedHeader = header !== null && (/^\d+(?:\.\d+)?$/.test(header.trim()) ||
      (Number.isFinite(Date.parse(header)) && new Date(header).toUTCString() === header)) ? retryAfterMs(header) : undefined;
    const delay = boundedBacktestRetryAfter(payload?.retry_after_ms) ?? boundedBacktestRetryAfter(parsedHeader);
    throw new BacktestRequestError(typeof payload?.error === 'string' ? payload.error : `Simulation indisponible (${response.status})`,
      typeof payload?.code === 'string' ? payload.code : 'BACKTEST_HTTP_ERROR', response.status, delay);
  }
  return validateBacktestReply(payload, request);
}

function validateBacktestReply(body: BacktestReply | null, request: BacktestRequest): BacktestReply {
  const summary = body?.result?.summary;
  const config = body?.result?.config;
  const coverage = body?.coverage;
  const requestedWindow = historicalWindow(Date.parse(request.startDate), Date.parse(request.endDate), request.timeframe as CandleInterval);
  if (!summary || !config || config.symbol !== request.pair || config.strategy !== request.strategy ||
      config.timeframe !== request.timeframe || config.initial_capital !== request.capital ||
      config.start_date !== request.startDate || config.end_date !== request.endDate ||
      config.stop_loss_pct !== request.stopLossPct || config.take_profit_pct !== request.takeProfitPct ||
      !coverage || coverage.complete !== true || !Number.isFinite(coverage.first_open_time) ||
      !Number.isFinite(coverage.end_exclusive) || coverage.end_exclusive <= coverage.first_open_time ||
      coverage.first_open_time !== requestedWindow.first || coverage.end_exclusive !== requestedWindow.endExclusive ||
      coverage.candles !== requestedWindow.count || coverage.warmup_candles !== backtestWarmup(request.strategy) ||
      typeof body.market_data_source !== 'string' || !body.market_data_source.trim()) {
    throw new Error('Réponse de simulation incohérente ou incomplète');
  }
  for (const name of ['total_pnl', 'total_pnl_pct', 'total_trades', 'max_drawdown', 'max_drawdown_pct', 'winning_trades', 'losing_trades', 'breakeven_trades',
    'max_consecutive_wins', 'max_consecutive_losses', 'avg_win', 'avg_loss', 'avg_holding_time_hours', 'best_trade', 'worst_trade', 'total_fees'] as const) {
    if (typeof summary[name] !== 'number' || !Number.isFinite(summary[name])) throw new Error('Résultat financier invalide');
  }
  for (const name of ['win_rate', 'sharpe_ratio', 'sortino_ratio', 'profit_factor', 'calmar_ratio', 'recovery_factor', 'annualized_return_pct'] as const) {
    if (summary[name] !== null && (typeof summary[name] !== 'number' || !Number.isFinite(summary[name]))) throw new Error('Ratio financier invalide');
  }
  const result = body.result as BacktestResult;
  if (!Array.isArray(result.trades) || !Array.isArray(result.equity_curve) || !Array.isArray(result.drawdown_curve) || !Array.isArray(result.monthly_returns) ||
      result.trades.length !== summary.total_trades || !Array.isArray(summary.metric_warnings) ||
      body.currency !== 'USDT' || body.pnl_basis !== 'net') throw new Error('Périmètre de simulation invalide');
  if (summary.total_trades !== summary.winning_trades + summary.losing_trades + summary.breakeven_trades ||
      summary.total_fees < 0 || (summary.win_rate !== null && (summary.win_rate < 0 || summary.win_rate > 100)) ||
      result.monthly_returns.some(m => !/^\d{4}-\d{2}$/.test(m.month) || !Number.isFinite(m.pnl) ||
        (m.pnl_pct !== null && !Number.isFinite(m.pnl_pct)) || !Number.isSafeInteger(m.trades) || m.trades < 0 || !Number.isFinite(m.win_rate))) throw new Error('Résultat financier invalide');
  const curve = result.equity_curve, drawdown = result.drawdown_curve;
  const step = (coverage.end_exclusive - coverage.first_open_time) / coverage.candles;
  if (curve.length !== coverage.candles + 1 || drawdown.length !== curve.length ||
      curve.some((p, i) => !Number.isFinite(p.value) || p.timestamp !== coverage.first_open_time + i * step) ||
      curve[0].value !== request.capital) throw new Error('Courbe incomplète');
  const close = (a: number, b: number) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= 1e-8 * Math.max(1, Math.abs(a), Math.abs(b));
  let peak = request.capital;
  if (drawdown.some((p, i) => { peak = Math.max(peak, curve[i].value); return p.timestamp !== curve[i].timestamp || !close(p.value, (peak - curve[i].value) / peak * 100); })) throw new Error('Drawdown incohérent');
  if (result.trades.some(t => !Number.isFinite(t.pnl) || !Number.isFinite(t.fees) || t.fees < 0) ||
      !close(curve.at(-1)!.value, request.capital + summary.total_pnl) ||
      !close(result.trades.reduce((sum, t) => sum + t.pnl, 0), summary.total_pnl) ||
      !close(result.trades.reduce((sum, t) => sum + t.fees, 0), summary.total_fees) ||
      !close(Math.max(...drawdown.map(p => p.value)), summary.max_drawdown_pct)) throw new Error('Totaux incohérents');
  return body as BacktestReply;
}
