/**
 * Binance Advanced Data Fetchers
 * Individual API fetchers extracted from binance-advanced.ts for maintainability
 */

const BINANCE_BASE = 'https://api.binance.com'
const BINANCE_FAPI = 'https://fapi.binance.com'

export interface OpenInterest {
  symbol: string
  openInterest: number
  time: number
}

export interface FundingRate {
  symbol: string
  fundingRate: number
  fundingTime: number
  markPrice: number
}

export interface LongShortRatio {
  symbol: string
  longShortRatio: number
  longAccount: number
  shortAccount: number
  timestamp: number
}

export interface OrderBookWall {
  price: number
  quantity: number
  total: number
  type: 'bid' | 'ask'
}

export interface WhaleTransaction {
  price: number
  quantity: number
  quoteQty: number
  time: number
  isBuyerMaker: boolean
}

export interface Ticker24h {
  symbol: string
  priceChange: number
  priceChangePercent: number
  lastPrice: number
  highPrice: number
  lowPrice: number
  volume: number
  quoteVolume: number
  count: number
}

export async function safeFetch<T>(url: string): Promise<T | null> {
  try {
    const res = await fetch(url, { next: { revalidate: 60 } })
    if (!res.ok) return null
    return res.json() as Promise<T>
  } catch {
    return null
  }
}

export function pairToSymbol(pair: string): string {
  return pair.replace('/', '').toUpperCase()
}

/** Open Interest — argent engage sur futures */
export async function getOpenInterest(pair: string): Promise<OpenInterest | null> {
  const symbol = pairToSymbol(pair)
  const data = await safeFetch<{ symbol: string; openInterest: string; time: number }>(
    `${BINANCE_FAPI}/fapi/v1/openInterest?symbol=${symbol}`
  )
  if (!data) return null
  const openInterest = parseFloat(data.openInterest)
  // CRITICAL: Reject NaN/Infinity
  if (!isFinite(openInterest)) {
    console.warn('[OPEN_INTEREST] Invalid openInterest value (NaN/Infinity), rejecting')
    return null
  }
  return {
    symbol: data.symbol,
    openInterest,
    time: data.time,
  }
}

/** Funding Rate — sentiment du marche futures */
export async function getFundingRate(pair: string): Promise<FundingRate | null> {
  const symbol = pairToSymbol(pair)
  const data = await safeFetch<Array<{ symbol: string; fundingRate: string; fundingTime: number; markPrice: string }>>(
    `${BINANCE_FAPI}/fapi/v1/fundingRate?symbol=${symbol}&limit=1`
  )
  if (!data?.[0]) return null
  const fundingRate = parseFloat(data[0].fundingRate)
  const markPrice = parseFloat(data[0].markPrice)
  // CRITICAL: Reject NaN/Infinity
  if (!isFinite(fundingRate) || !isFinite(markPrice)) {
    console.warn('[FUNDING_RATE] Invalid fundingRate or markPrice (NaN/Infinity), rejecting')
    return null
  }
  return {
    symbol: data[0].symbol,
    fundingRate,
    fundingTime: data[0].fundingTime,
    markPrice,
  }
}

/** Ratio Long/Short des top traders */
export async function getTopLongShortRatio(pair: string): Promise<LongShortRatio | null> {
  const symbol = pairToSymbol(pair)
  const data = await safeFetch<Array<{ symbol: string; longShortRatio: string; longAccount: string; shortAccount: string; timestamp: number }>>(
    `${BINANCE_FAPI}/futures/data/topLongShortPositionRatio?symbol=${symbol}&period=1h&limit=1`
  )
  if (!data?.[0]) return null
  const longShortRatio = parseFloat(data[0].longShortRatio)
  const longAccount = parseFloat(data[0].longAccount)
  const shortAccount = parseFloat(data[0].shortAccount)
  // CRITICAL: Reject NaN/Infinity
  if (!isFinite(longShortRatio) || !isFinite(longAccount) || !isFinite(shortAccount)) {
    console.warn('[TOP_LONG_SHORT] Invalid ratio values (NaN/Infinity), rejecting')
    return null
  }
  return {
    symbol: data[0].symbol,
    longShortRatio,
    longAccount,
    shortAccount,
    timestamp: data[0].timestamp,
  }
}

/** Ratio acheteurs/vendeurs agressifs (taker) */
export async function getTakerRatio(pair: string): Promise<LongShortRatio | null> {
  const symbol = pairToSymbol(pair)
  const data = await safeFetch<Array<{ buySellRatio: string; buyVol: string; sellVol: string; timestamp: number }>>(
    `${BINANCE_FAPI}/futures/data/takerlongshortRatio?symbol=${symbol}&period=1h&limit=1`
  )
  if (!data?.[0]) return null
  const longShortRatio = parseFloat(data[0].buySellRatio)
  const longAccount = parseFloat(data[0].buyVol)
  const shortAccount = parseFloat(data[0].sellVol)
  // CRITICAL: Reject NaN/Infinity
  if (!isFinite(longShortRatio) || !isFinite(longAccount) || !isFinite(shortAccount)) {
    console.warn('[TAKER_RATIO] Invalid ratio values (NaN/Infinity), rejecting')
    return null
  }
  return {
    symbol,
    longShortRatio,
    longAccount,
    shortAccount,
    timestamp: data[0].timestamp,
  }
}

/** Ratio global long/short retail */
export async function getGlobalRatio(pair: string): Promise<LongShortRatio | null> {
  const symbol = pairToSymbol(pair)
  const data = await safeFetch<Array<{ symbol: string; longShortRatio: string; longAccount: string; shortAccount: string; timestamp: number }>>(
    `${BINANCE_FAPI}/futures/data/globalLongShortAccountRatio?symbol=${symbol}&period=1h&limit=1`
  )
  if (!data?.[0]) return null
  const longShortRatio = parseFloat(data[0].longShortRatio)
  const longAccount = parseFloat(data[0].longAccount)
  const shortAccount = parseFloat(data[0].shortAccount)
  // CRITICAL: Reject NaN/Infinity
  if (!isFinite(longShortRatio) || !isFinite(longAccount) || !isFinite(shortAccount)) {
    console.warn('[GLOBAL_RATIO] Invalid ratio values (NaN/Infinity), rejecting')
    return null
  }
  return {
    symbol: data[0].symbol,
    longShortRatio,
    longAccount,
    shortAccount,
    timestamp: data[0].timestamp,
  }
}

/** Order Book profond — detecte les murs d'achat/vente */
export async function getOrderBookWalls(
  pair: string,
  limit = 1000,
  minWallSize = 50,
): Promise<{ bids: OrderBookWall[]; asks: OrderBookWall[] }> {
  const symbol = pairToSymbol(pair)
  const data = await safeFetch<{ bids: [string, string][]; asks: [string, string][] }>(
    `${BINANCE_BASE}/api/v3/depth?symbol=${symbol}&limit=${limit}`
  )
  if (!data) return { bids: [], asks: [] }

  const processOrders = (orders: [string, string][], type: 'bid' | 'ask'): OrderBookWall[] => {
    return orders
      .map(([price, qty]) => ({
        price: parseFloat(price),
        quantity: parseFloat(qty),
        total: parseFloat(price) * parseFloat(qty),
        type,
      }))
      // CRITICAL: Filter NaN/Infinity before size filtering
      .filter((o) => isFinite(o.price) && isFinite(o.quantity) && isFinite(o.total))
      .filter((o) => o.total >= minWallSize * 1000)
      .sort((a, b) => b.total - a.total)
      .slice(0, 5)
  }

  return {
    bids: processOrders(data.bids, 'bid'),
    asks: processOrders(data.asks, 'ask'),
  }
}

/** Trades recents gros volume — mouvements de whales (>$100K) */
export async function getWhaleTransactions(
  pair: string,
  minUsdValue = 100000,
): Promise<WhaleTransaction[]> {
  const symbol = pairToSymbol(pair)
  const data = await safeFetch<Array<{ p: string; q: string; T: number; m: boolean }>>(
    `${BINANCE_BASE}/api/v3/aggTrades?symbol=${symbol}&limit=500`
  )
  if (!data) return []

  return data
    .map((t) => ({
      price: parseFloat(t.p),
      quantity: parseFloat(t.q),
      quoteQty: parseFloat(t.p) * parseFloat(t.q),
      time: t.T,
      isBuyerMaker: t.m,
    }))
    // CRITICAL: Filter NaN/Infinity before threshold filtering
    .filter((t) => isFinite(t.price) && isFinite(t.quantity) && isFinite(t.quoteQty))
    .filter((t) => t.quoteQty >= minUsdValue)
    .sort((a, b) => b.quoteQty - a.quoteQty)
}

/** Statistiques 24H */
export async function getTicker24h(pair: string): Promise<Ticker24h | null> {
  const symbol = pairToSymbol(pair)
  const data = await safeFetch<{
    symbol: string
    priceChange: string
    priceChangePercent: string
    lastPrice: string
    highPrice: string
    lowPrice: string
    volume: string
    quoteVolume: string
    count: number
  }>(`${BINANCE_BASE}/api/v3/ticker/24hr?symbol=${symbol}`)
  if (!data) return null
  const ticker = {
    symbol: data.symbol,
    priceChange: parseFloat(data.priceChange),
    priceChangePercent: parseFloat(data.priceChangePercent),
    lastPrice: parseFloat(data.lastPrice),
    highPrice: parseFloat(data.highPrice),
    lowPrice: parseFloat(data.lowPrice),
    volume: parseFloat(data.volume),
    quoteVolume: parseFloat(data.quoteVolume),
    count: data.count,
  }
  // CRITICAL: Reject NaN/Infinity prices
  if (
    !isFinite(ticker.lastPrice) ||
    !isFinite(ticker.highPrice) ||
    !isFinite(ticker.lowPrice) ||
    !isFinite(ticker.priceChange)
  ) {
    console.warn('[TICKER24H] Invalid prices detected (NaN/Infinity), rejecting ticker')
    return null
  }
  return ticker
}
