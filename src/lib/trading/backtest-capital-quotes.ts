// Explicit OHLC research convention only; not a broker execution adapter.
import type { BacktestConfig, Candle } from '@/types/trading';
import { CANDLE_INTERVAL_MS, type CandleInterval } from '../exchange/candle-contract.ts';

type Ohlc = Pick<Candle, 'open' | 'high' | 'low' | 'close'>;
export interface CapitalQuoteBar { timestamp: number; bid: Ohlc; ask: Ohlc }
export interface CapitalBidAskResearchExecution {
  mode: 'capital_bid_ask_ohlc_research_v1';
  symbol: string;
  interval_ms: number;
  residual_slippage_pct: number;
  fee_rate: number;
  quotes: CapitalQuoteBar[];
  provenance: {
    kind: 'synthetic' | 'documented';
    corpus_sha256: string;
    source: string;
    first_timestamp: number;
    last_timestamp: number;
    signal_midpoint: 'fieldwise_bid_ask_mean';
    signal_volume: 'captured_last_traded_volume';
    residual_slippage: string;
    fees: string;
  };
}
// Only prepareCapitalExecution can construct an accepted, privately stored tape.
export interface PreparedCapitalExecution {
  readonly mode: CapitalBidAskResearchExecution['mode'];
  readonly report: Readonly<Record<string, unknown>>;
}
interface Tape {
  config: Pick<BacktestConfig, 'symbol' | 'timeframe' | 'fee_rate' | 'slippage_pct'>;
  quotes: Map<number, CapitalQuoteBar>;
}
const tapes = new WeakMap<PreparedCapitalExecution, Tape>();
const fields = ['open', 'high', 'low', 'close'] as const;
const known = (value: unknown) => typeof value === 'string' && value.trim().length > 0 &&
  !/^(unknown|undefined|null|n\/a)$/i.test(value.trim());
const validOhlc = (q: Ohlc) => q && fields.every(k => Number.isFinite(q[k]) && q[k] > 0) &&
  q.high >= Math.max(q.open, q.close, q.low) && q.low <= Math.min(q.open, q.close, q.high);

export function prepareCapitalExecution(config: BacktestConfig, candles: Candle[],
  execution: CapitalBidAskResearchExecution | undefined, hasNetContext: boolean
): PreparedCapitalExecution | undefined {
  if (execution === undefined) return undefined;
  // Copy before validation; the caller cannot mutate a validated tape later.
  const value = structuredClone(execution);
  const p = value?.provenance;
  const step = CANDLE_INTERVAL_MS[config.timeframe as CandleInterval];
  if (!hasNetContext || !value || value.mode !== 'capital_bid_ask_ohlc_research_v1' ||
      value.symbol !== config.symbol || !Number.isSafeInteger(value.interval_ms) ||
      value.interval_ms <= 0 || value.interval_ms !== step ||
      !Number.isFinite(value.residual_slippage_pct) || value.residual_slippage_pct < 0 || value.residual_slippage_pct >= 100 ||
      value.residual_slippage_pct !== config.slippage_pct || !Number.isFinite(value.fee_rate) ||
      value.fee_rate < 0 || value.fee_rate >= 1 || value.fee_rate !== config.fee_rate ||
      !p || !['synthetic', 'documented'].includes(p.kind) ||
      typeof p.corpus_sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(p.corpus_sha256) ||
      ![p.source, p.residual_slippage, p.fees].every(known) ||
      p.signal_midpoint !== 'fieldwise_bid_ask_mean' || p.signal_volume !== 'captured_last_traded_volume' ||
      !Array.isArray(value.quotes) || value.quotes.length !== candles.length || !candles.length ||
      p.first_timestamp !== candles[0].timestamp || p.last_timestamp !== candles[candles.length - 1].timestamp) {
    throw new Error('Invalid Capital quote research contract');
  }
  const quotes = new Map<number, CapitalQuoteBar>();
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i], q = value.quotes[i];
    if (!c || !q || !Number.isSafeInteger(c.timestamp) || !Number.isSafeInteger(q.timestamp) ||
        c.timestamp !== q.timestamp || (i > 0 && c.timestamp - candles[i - 1].timestamp !== step) ||
        !Number.isFinite(c.volume) || c.volume < 0 || !validOhlc(q.bid) || !validOhlc(q.ask) ||
        !fields.every(k => q.bid[k] <= q.ask[k] && c[k] === (q.bid[k] + q.ask[k]) / 2)) {
      throw new Error('Invalid, discontinuous or unlinked Capital quotes');
    }
    quotes.set(q.timestamp, q);
  }
  const report = Object.freeze({ mode: value.mode, symbol: value.symbol, interval_ms: value.interval_ms,
    provenance: Object.freeze({ ...p }), quote_count: quotes.size,
    residual_slippage_pct: value.residual_slippage_pct, fee_rate: value.fee_rate,
    entry_price_basis: 'ASK_BUY_BID_SELL_PLUS_RESIDUAL_ONCE',
    protection_price_basis: 'BID_LONG_ASK_SHORT', spread_accounting: 'QUOTE_PRICES_ONCE',
    signal_high_low: 'MEAN_OF_SIDE_EXTREMA_NOT_SYNCHRONIZED_MID_TICK_EXTREMA',
    intrabar_policy: 'OPEN_GAPS_FIRST_STOP_BEFORE_TARGET_PRIOR_BAR_TRAILING',
    equity_basis: 'LIQUIDATING_SIDE_CLOSE_EXCLUDES_FUTURE_EXIT_FEES_AND_SLIPPAGE',
    qualification: 'OHLC_RESEARCH_ONLY_NOT_REAL_CFD_COST_OR_EXECUTION_QUALIFIED',
    unqualified: 'TICK_ORDER_LIQUIDITY_FUNDING_HISTORICAL_FEES_FX_MARGIN_CFD_UNITS',
  });
  const prepared = Object.freeze({ mode: value.mode, report });
  tapes.set(prepared, { config: { symbol: config.symbol, timeframe: config.timeframe,
    fee_rate: config.fee_rate, slippage_pct: config.slippage_pct }, quotes });
  return prepared;
}

function tapeFor(execution: PreparedCapitalExecution): Tape {
  const tape = tapes.get(execution);
  if (!tape) throw new Error('Unvalidated Capital quote execution');
  return tape;
}

export function capitalCandle(execution: PreparedCapitalExecution | undefined, candle: Candle,
  side: 'buy' | 'sell', liquidating = true): Candle {
  if (execution === undefined) return candle;
  const q = tapeFor(execution).quotes.get(candle.timestamp);
  if (!q) throw new Error('Missing Capital quote timestamp');
  const useBid = liquidating ? side === 'buy' : side === 'sell';
  return { ...candle, ...(useBid ? q.bid : q.ask) };
}

export function capitalOpeningPrice(execution: PreparedCapitalExecution | undefined, candle: Candle,
  side: 'buy' | 'sell', config: BacktestConfig): number {
  if (execution === undefined) return candle.close;
  const expected = tapeFor(execution).config;
  if (config.symbol !== expected.symbol || config.timeframe !== expected.timeframe ||
      config.fee_rate !== expected.fee_rate || config.slippage_pct !== expected.slippage_pct) {
    throw new Error('Capital execution/config mismatch');
  }
  return capitalCandle(execution, candle, side, false).open;
}
