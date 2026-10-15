// Public Kraken spot observations. This module deliberately exposes market
// data only; authenticated trading remains behind the broker execution gate.
import type { Candle } from '@/lib/agents/types';
import { readPublicJSON, type ReadOptions, type ReadResult } from '../data/read-transport.ts';
import { CANDLE_INTERVAL_MS as INTERVAL_MS, historicalWindow, type CandleInterval as Interval } from './candle-contract.ts';

const KRAKEN_BASE = 'https://api.kraken.com';
const KRAKEN_INTERVAL: Record<Interval, number> = {
  '1m': 1,
  '5m': 5,
  '15m': 15,
  '1h': 60,
  '4h': 240,
  '1d': 1440,
};
const KRAKEN_ASSET: Record<string, string> = { BTC: 'XBT', DOGE: 'XDG' };
export const MIN_CANDLES = 200;

export interface KlineFetchResult {
  candles: Candle[];
  source: 'kraken' | 'none';
  pair: string;
  interval: Interval;
  timestamp_basis: 'open';
  volume_available: boolean;
  fetched_at: number;
  request_started_at: number;
  quote_currency: string;
  read: Omit<ReadResult, 'body'>;
  unavailable_reason?: string;
}

export function pairToKrakenSymbol(pair: string): string {
  const normalized = pair.trim().toUpperCase();
  if (!/^[A-Z0-9]{1,15}\/[A-Z0-9]{1,15}$/.test(normalized)) throw new Error('Explicit BASE/QUOTE pair required');
  const [base, quote] = normalized.split('/');
  return `${KRAKEN_ASSET[base] ?? base}${KRAKEN_ASSET[quote] ?? quote}`;
}

function numeric(value: unknown): number {
  if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return NaN;
  return Number(value);
}

function validCandle(candle: Candle): boolean {
  return Number.isSafeInteger(candle.timestamp) && candle.timestamp > 0 && candle.timestamp <= Date.now() + 5000 &&
    [candle.open, candle.high, candle.low, candle.close].every(value => Number.isFinite(value) && value > 0) &&
    Number.isFinite(candle.volume) && candle.volume >= 0 && candle.high >= Math.max(candle.open, candle.close, candle.low) &&
    candle.low <= Math.min(candle.open, candle.close, candle.high);
}

function unwrapResult(body: unknown): Record<string, unknown> | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const envelope = body as Record<string, unknown>;
  if (!Array.isArray(envelope.error) || envelope.error.length !== 0 || !envelope.result ||
      typeof envelope.result !== 'object' || Array.isArray(envelope.result)) return null;
  return envelope.result as Record<string, unknown>;
}

function marketRows(result: Record<string, unknown>): unknown[] | null {
  const entry = Object.entries(result).find(([key, value]) => key !== 'last' && Array.isArray(value));
  return entry ? entry[1] as unknown[] : null;
}

function parseRows(rows: unknown[], interval: Interval, first: number, endExclusive: number): Candle[] | null {
  const step = INTERVAL_MS[interval];
  const candles: Candle[] = [];
  for (const row of rows) {
    if (!Array.isArray(row) || row.length < 7) return null;
    const timestamp = numeric(row[0]) * 1000;
    if (timestamp < first || timestamp >= endExclusive) continue;
    const candle = { timestamp, open: numeric(row[1]), high: numeric(row[2]), low: numeric(row[3]),
      close: numeric(row[4]), volume: numeric(row[6]) };
    if (!validCandle(candle) || timestamp % step !== 0 ||
        candles.length > 0 && timestamp - candles[candles.length - 1].timestamp !== step) return null;
    candles.push(candle);
  }
  return candles;
}

export async function fetchKlines(pair: string, interval: Interval = '1h', limit = 200,
  options: ReadOptions = {}): Promise<Candle[]> {
  return (await fetchKlinesWithSource(pair, interval, limit, undefined, options)).candles;
}

export async function fetchKlinesWithSource(pair: string, interval: Interval = '1h', limit = 200,
  window?: { startTime: number; endTime: number }, options: ReadOptions = {}): Promise<KlineFetchResult> {
  const normalized = pair.trim().toUpperCase();
  const symbol = pairToKrakenSymbol(normalized);
  if (!Object.hasOwn(INTERVAL_MS, interval) || !Number.isInteger(limit) || limit < 1 || limit > 720) {
    throw new Error('Invalid candle interval or limit');
  }
  const step = INTERVAL_MS[interval];
  const closedEnd = Math.floor(Date.now() / step) * step;
  if (window && (!Number.isSafeInteger(window.startTime) || !Number.isSafeInteger(window.endTime) ||
      window.startTime <= 0 || window.endTime < window.startTime || window.endTime >= closedEnd ||
      window.startTime % step !== 0 || (window.endTime + 1) % step !== 0 ||
      (window.endTime + 1 - window.startTime) / step !== limit)) throw new Error('Invalid closed candle window');
  const endExclusive = window ? window.endTime + 1 : closedEnd;
  const first = window ? window.startTime : endExclusive - limit * step;
  const query = new URLSearchParams({ pair: symbol, interval: String(KRAKEN_INTERVAL[interval]), since: String(first / 1000) });
  const { body, ...read } = await readPublicJSON(`${KRAKEN_BASE}/0/public/OHLC?${query}`, options);
  const base = { pair: normalized, quote_currency: normalized.split('/')[1], interval, timestamp_basis: 'open' as const,
    fetched_at: read.completed_at, request_started_at: read.started_at, read };
  const empty = (reason: string): KlineFetchResult => ({ ...base, candles: [], source: 'none', volume_available: false, unavailable_reason: reason });
  if (read.state !== 'confirmed' || read.status !== 200) return empty(read.reason ?? 'matching_candles_unavailable');
  const result = unwrapResult(body);
  const rows = result ? marketRows(result) : null;
  const candles = rows ? parseRows(rows, interval, first, endExclusive) : null;
  if (!candles || candles.length !== limit || candles[0]?.timestamp !== first || candles.at(-1)!.timestamp + step !== endExclusive) {
    return { ...empty('invalid_or_incomplete_candles'), read: { ...read, state: 'failed', reason: 'invalid_or_incomplete_candles',
      phases: [...read.phases.filter(phase => phase !== 'confirmed'), 'failed'] } };
  }
  return { ...base, candles, source: 'kraken', volume_available: true };
}

/** Kraken retains only its recent OHLC window. Requests outside that window
 * fail closed instead of silently shortening a backtest. */
export async function fetchHistoricalKlines(pair: string, interval: Interval, start: number, end: number,
  options: ReadOptions = {}) {
  const window = historicalWindow(start, end, interval);
  const normalized = pair.trim().toUpperCase();
  const metadata = { pair: normalized, quote_currency: normalized.split('/')[1], interval, timestamp_basis: 'open' as const };
  if (window.count > 720) {
    return { ...window, ...metadata, volume_available: false, candles: [] as Candle[], sources: [] as string[], complete: false,
      read: null, resume_from: window.first, unavailable_reason: 'kraken_ohlc_retention_exceeded' };
  }
  const page = await fetchKlinesWithSource(pair, interval, window.count,
    { startTime: window.first, endTime: window.endExclusive - 1 }, options);
  if (page.candles.length !== window.count) {
    return { ...window, ...metadata, volume_available: false, candles: [] as Candle[], sources: [] as string[], complete: false,
      read: page.read, resume_from: window.first, unavailable_reason: page.unavailable_reason ?? 'historical_range_incomplete' };
  }
  return { ...window, ...metadata, volume_available: true, candles: page.candles, sources: ['kraken'], complete: true,
    unavailable_reason: undefined };
}

export interface PaperQuote { pair: string; price: number; observed_at: number; source: 'kraken_trades' }

/** Last observed public trade. This is an educational mark, never an
 * executable bid/ask or proof of fill. */
export async function fetchPaperQuote(pair: string, options: ReadOptions = {}): Promise<PaperQuote | null> {
  const normalized = pair.trim().toUpperCase();
  const symbol = pairToKrakenSymbol(normalized);
  const result = await readPublicJSON(`${KRAKEN_BASE}/0/public/Trades?${new URLSearchParams({ pair: symbol, count: '1' })}`, options);
  if (result.state !== 'confirmed' || result.status !== 200) return null;
  const envelope = unwrapResult(result.body);
  const rows = envelope ? marketRows(envelope) : null;
  const raw = rows?.at(-1);
  if (!Array.isArray(raw) || raw.length < 3) return null;
  const price = numeric(raw[0]);
  const observed_at = Math.round(numeric(raw[2]) * 1000);
  if (!Number.isFinite(price) || price <= 0 || price >= 1e12 || !Number.isSafeInteger(observed_at) ||
      observed_at < Date.now() - 120000 || observed_at > Date.now() + 5000) return null;
  return { pair: normalized, price, observed_at, source: 'kraken_trades' };
}
