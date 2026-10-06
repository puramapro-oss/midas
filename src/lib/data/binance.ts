// =============================================================================
// MIDAS — Binance Unified Data Module
// Re-exporte les modules Binance existants (binance-public + binance-advanced)
// pour exposer une surface unique conformément au brief MIDAS-BRIEF-ULTIMATE.
// Aucune clé API requise.
// =============================================================================

export {
  pairToSymbol,
  fetchKlines,
} from '@/lib/exchange/binance-public';

export type {
  // re-exports types depuis binance-advanced si présents
} from '@/lib/exchange/binance-advanced';

// Réexports nommés des helpers Futures + order book + whales
export * as binanceAdvanced from '@/lib/exchange/binance-advanced';

const BINANCE_BASE = 'https://api.binance.com';

export interface Ticker24h {
  symbol: string;
  priceChange: number;
  priceChangePercent: number;
  lastPrice: number;
  highPrice: number;
  lowPrice: number;
  volume: number;
  quoteVolume: number;
  count: number;
}

export async function fetchTicker24h(symbol: string): Promise<Ticker24h | null> {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10_000); // 10s timeout
    const res = await fetch(`${BINANCE_BASE}/api/v3/ticker/24hr?symbol=${symbol.toUpperCase()}`, {
      next: { revalidate: 30 },
      signal: controller.signal,
    });
    clearTimeout(timeout);
    if (!res.ok) return null;
    const raw = (await res.json()) as Record<string, string>;
    const ticker = {
      symbol: String(raw.symbol),
      priceChange: Number(raw.priceChange),
      priceChangePercent: Number(raw.priceChangePercent),
      lastPrice: Number(raw.lastPrice),
      highPrice: Number(raw.highPrice),
      lowPrice: Number(raw.lowPrice),
      volume: Number(raw.volume),
      quoteVolume: Number(raw.quoteVolume),
      count: Number(raw.count),
    };
    // CRITICAL: Reject NaN/Infinity prices
    if (
      !isFinite(ticker.lastPrice) ||
      !isFinite(ticker.highPrice) ||
      !isFinite(ticker.lowPrice) ||
      !isFinite(ticker.priceChange)
    ) {
      console.warn('[TICKER24H] Invalid prices detected (NaN/Infinity), rejecting ticker');
      return null;
    }
    return ticker;
  } catch {
    return null;
  }
}

export interface OrderBookSnapshot {
  bids: Array<[number, number]>;
  asks: Array<[number, number]>;
  lastUpdateId: number;
}

export async function fetchOrderBook(symbol: string, limit = 1000): Promise<OrderBookSnapshot | null> {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10_000); // 10s timeout
    const res = await fetch(`${BINANCE_BASE}/api/v3/depth?symbol=${symbol.toUpperCase()}&limit=${limit}`, {
      next: { revalidate: 15 },
      signal: controller.signal,
    });
    clearTimeout(timeout);
    if (!res.ok) return null;
    const raw = (await res.json()) as { bids: [string, string][]; asks: [string, string][]; lastUpdateId: number };
    const book: OrderBookSnapshot = {
      bids: raw.bids
        .map(([p, q]): [number, number] => [Number(p), Number(q)])
        .filter(([p, q]) => isFinite(p) && isFinite(q)),
      asks: raw.asks
        .map(([p, q]): [number, number] => [Number(p), Number(q)])
        .filter(([p, q]) => isFinite(p) && isFinite(q)),
      lastUpdateId: raw.lastUpdateId,
    };
    // CRITICAL: Reject if all prices are invalid
    if (book.bids.length === 0 && book.asks.length === 0 && (raw.bids.length > 0 || raw.asks.length > 0)) {
      console.warn('[ORDERBOOK] All bid/ask prices were invalid (NaN/Infinity), rejecting book');
      return null;
    }
    return book;
  } catch {
    return null;
  }
}

export interface AggTrade {
  price: number;
  qty: number;
  quoteQty: number;
  time: number;
  isBuyerMaker: boolean;
}

export async function fetchAggTrades(symbol: string, limit = 500): Promise<AggTrade[]> {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10_000); // 10s timeout
    const res = await fetch(`${BINANCE_BASE}/api/v3/aggTrades?symbol=${symbol.toUpperCase()}&limit=${limit}`, {
      next: { revalidate: 10 },
      signal: controller.signal,
    });
    clearTimeout(timeout);
    if (!res.ok) return [];
    const raw = (await res.json()) as Array<{ p: string; q: string; T: number; m: boolean }>;
    return raw
      .map((t) => {
        const price = Number(t.p);
        const qty = Number(t.q);
        return {
          price,
          qty,
          quoteQty: price * qty,
          time: t.T,
          isBuyerMaker: t.m,
        };
      })
      .filter((trade) => {
        // CRITICAL: Reject NaN/Infinity prices and quantities
        if (!isFinite(trade.price) || !isFinite(trade.qty) || !isFinite(trade.quoteQty)) {
          console.warn('[AGGTRADES] Invalid trade prices/quantities detected (NaN/Infinity), filtering out');
          return false;
        }
        return true;
      });
  } catch {
    return [];
  }
}

/** Whales = trades > seuilUSD */
export async function fetchWhaleTrades(symbol: string, minUsd = 100_000): Promise<AggTrade[]> {
  const trades = await fetchAggTrades(symbol, 1000);
  return trades.filter((t) => t.quoteQty >= minUsd);
}
