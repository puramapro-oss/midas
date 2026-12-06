// Public Binance reads. Quotes retain their exchange units; no USD conversion.
export { pairToSymbol, fetchKlines } from '@/lib/exchange/binance-public';
export * as binanceAdvanced from '@/lib/exchange/binance-advanced';
import { pairToSymbol } from '../exchange/binance-public.ts';
import { readPublicJSON, type ReadOptions } from './read-transport.ts';

const BINANCE_BASE = 'https://api.binance.com';
const num = (value: unknown) => typeof value === 'number' || typeof value === 'string' && value.trim() ? Number(value) : NaN;
function symbolQuery(symbol: string) { return new URLSearchParams({ symbol: pairToSymbol(symbol) }); }

export interface Ticker24h {
  symbol: string; priceChange: number; priceChangePercent: number; lastPrice: number;
  highPrice: number; lowPrice: number; volume: number; quoteVolume: number; count: number;
  openTime: number; closeTime: number; source: 'binance'; fetched_at: number;
}
export async function fetchTicker24h(symbol: string, options: ReadOptions = {}): Promise<Ticker24h | null> {
  const query = symbolQuery(symbol);
  const result = await readPublicJSON(`${BINANCE_BASE}/api/v3/ticker/24hr?${query}`, options);
  if (result.state !== 'confirmed' || !result.body || typeof result.body !== 'object') return null;
  const raw = result.body as Record<string, unknown>;
  const ticker: Ticker24h = { symbol: String(raw.symbol), priceChange: num(raw.priceChange), priceChangePercent: num(raw.priceChangePercent),
    lastPrice: num(raw.lastPrice), highPrice: num(raw.highPrice), lowPrice: num(raw.lowPrice), volume: num(raw.volume),
    quoteVolume: num(raw.quoteVolume), count: num(raw.count), openTime: num(raw.openTime), closeTime: num(raw.closeTime),
    source: 'binance', fetched_at: result.completed_at };
  if (ticker.symbol !== query.get('symbol') || ![ticker.priceChange, ticker.priceChangePercent, ticker.volume, ticker.quoteVolume].every(Number.isFinite) ||
      ticker.volume < 0 || ticker.quoteVolume < 0 || !Number.isSafeInteger(ticker.count) || ticker.count < 0 ||
      ![ticker.lastPrice, ticker.highPrice, ticker.lowPrice].every(n => Number.isFinite(n) && n > 0) ||
      ticker.highPrice < ticker.lastPrice || ticker.lowPrice > ticker.lastPrice ||
      !Number.isSafeInteger(ticker.openTime) || ticker.openTime <= 0 || !Number.isSafeInteger(ticker.closeTime) ||
      ticker.openTime >= ticker.closeTime || ticker.closeTime > Date.now() + 5000 || ticker.closeTime < Date.now() - 120_000) return null;
  return ticker;
}

export interface OrderBookSnapshot {
  bids: Array<[number, number]>; asks: Array<[number, number]>; lastUpdateId: number;
  symbol: string; source: 'binance'; fetched_at: number; timestamp_basis: 'received';
}
export async function fetchOrderBook(symbol: string, limit = 1000, options: ReadOptions = {}): Promise<OrderBookSnapshot | null> {
  if (!Number.isInteger(limit) || limit < 1 || limit > 5000) throw new Error('Invalid depth limit');
  const query = symbolQuery(symbol); query.set('limit', String(limit));
  const result = await readPublicJSON(`${BINANCE_BASE}/api/v3/depth?${query}`, options);
  if (result.state !== 'confirmed' || !result.body || typeof result.body !== 'object') return null;
  const raw = result.body as Record<string, unknown>;
  if (!Number.isSafeInteger(raw.lastUpdateId) || (raw.lastUpdateId as number) < 0) return null;
  const side = (rows: unknown, direction: number): Array<[number, number]> | null => {
    if (!Array.isArray(rows) || !rows.length || rows.length > limit) return null;
    const out: Array<[number, number]> = [];
    for (const row of rows) {
      if (!Array.isArray(row) || row.length !== 2) return null;
      const price = num(row[0]); const qty = num(row[1]);
      if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(qty) || qty <= 0 ||
        out.length > 0 && (price - out[out.length - 1][0]) * direction <= 0) return null;
      out.push([price, qty]);
    }
    return out;
  };
  const bids = side(raw.bids, -1); const asks = side(raw.asks, 1);
  if (!bids || !asks || bids[0][0] >= asks[0][0]) return null;
  return { bids, asks, lastUpdateId: raw.lastUpdateId as number, symbol: query.get('symbol')!, source: 'binance',
    fetched_at: result.completed_at, timestamp_basis: 'received' };
}

export interface AggTrade {
  price: number; qty: number; quoteQty: number; time: number; isBuyerMaker: boolean;
  id: number; symbol: string; source: 'binance'; quote_unit: 'requested_symbol_quote_asset';
}
export async function fetchAggTrades(symbol: string, limit = 500, options: ReadOptions = {}): Promise<AggTrade[]> {
  if (!Number.isInteger(limit) || limit < 1 || limit > 1000) throw new Error('Invalid trade limit');
  const query = symbolQuery(symbol); query.set('limit', String(limit));
  const result = await readPublicJSON(`${BINANCE_BASE}/api/v3/aggTrades?${query}`, options);
  if (result.state !== 'confirmed' || !Array.isArray(result.body) || result.body.length > limit) return [];
  const trades: AggTrade[] = [];
  for (const raw of result.body) {
    if (!raw || typeof raw !== 'object') return [];
    const price = num(raw.p); const qty = num(raw.q); const time = num(raw.T); const id = num(raw.a);
    const previous = trades[trades.length - 1];
    if (![price, qty, price * qty].every(n => Number.isFinite(n) && n > 0) || !Number.isSafeInteger(time) || time <= 0 ||
      time > Date.now() + 5000 || !Number.isSafeInteger(id) || id < 0 || typeof raw.m !== 'boolean' ||
      previous && (id <= previous.id || time < previous.time)) return [];
    trades.push({ price, qty, quoteQty: price * qty, time, isBuyerMaker: raw.m, id,
      symbol: query.get('symbol')!, source: 'binance', quote_unit: 'requested_symbol_quote_asset' });
  }
  // Old trades are not presented as recent activity. No indicative replacement.
  if (trades.length && trades[trades.length - 1].time < Date.now() - 120_000) return [];
  return trades;
}

/** Threshold in the symbol's quote asset (USDT, BTC, EUR...), never implicit USD. */
export async function fetchWhaleTrades(symbol: string, minQuoteQty = 100_000, options: ReadOptions = {}): Promise<AggTrade[]> {
  if (!Number.isFinite(minQuoteQty) || minQuoteQty <= 0) throw new Error('Invalid quote amount threshold');
  const trades = await fetchAggTrades(symbol, 1000, options);
  return trades.filter(t => t.quoteQty >= minQuoteQty);
}
