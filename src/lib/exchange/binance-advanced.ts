/**
 * Binance Advanced Data — Futures, Liquidations, Order Book profond
 * APIs GRATUITES que les concurrents n'exploitent pas
 */

import {
  getOpenInterest,
  getFundingRate,
  getTopLongShortRatio,
  getTakerRatio,
  getGlobalRatio,
  getOrderBookWalls,
  getWhaleTransactions,
  getTicker24h,
  type OpenInterest,
  type FundingRate,
  type LongShortRatio,
  type OrderBookWall,
  type WhaleTransaction,
  type Ticker24h,
} from './binance-advanced-fetchers'

export {
  getOpenInterest,
  getFundingRate,
  getTopLongShortRatio,
  getTakerRatio,
  getGlobalRatio,
  getOrderBookWalls,
  getWhaleTransactions,
  getTicker24h,
}

export interface BinanceAdvancedData {
  openInterest: OpenInterest | null
  fundingRate: FundingRate | null
  topLongShortRatio: LongShortRatio | null
  takerRatio: LongShortRatio | null
  globalRatio: LongShortRatio | null
  orderBookWalls: { bids: OrderBookWall[]; asks: OrderBookWall[] }
  whaleTransactions: WhaleTransaction[]
  ticker24h: Ticker24h | null
}

/** Recupere TOUTES les donnees avancees pour une paire */
export async function getAdvancedData(pair: string): Promise<BinanceAdvancedData> {
  const [openInterest, fundingRate, topLongShortRatio, takerRatio, globalRatio, orderBookWalls, whaleTransactions, ticker24h] =
    await Promise.all([
      getOpenInterest(pair),
      getFundingRate(pair),
      getTopLongShortRatio(pair),
      getTakerRatio(pair),
      getGlobalRatio(pair),
      getOrderBookWalls(pair),
      getWhaleTransactions(pair),
      getTicker24h(pair),
    ])

  return {
    openInterest,
    fundingRate,
    topLongShortRatio,
    takerRatio,
    globalRatio,
    orderBookWalls,
    whaleTransactions,
    ticker24h,
  }
}

/** Analyse le sentiment des futures pour determiner la direction */
export function analyzeFuturesSentiment(data: BinanceAdvancedData): {
  signal: 'BULLISH' | 'BEARISH' | 'NEUTRAL'
  confidence: number
  reasons: string[]
} {
  let score = 0
  const reasons: string[] = []

  // Funding rate analysis
  if (data.fundingRate) {
    if (data.fundingRate.fundingRate > 0.001) {
      score -= 1
      reasons.push('Funding rate eleve — marche trop bullish (danger)')
    } else if (data.fundingRate.fundingRate < -0.0005) {
      score += 1
      reasons.push('Funding rate negatif — opportunite d\'achat')
    }
  }

  // Long/Short ratio top traders
  if (data.topLongShortRatio) {
    if (data.topLongShortRatio.longAccount > 0.65) {
      score += 1
      reasons.push(`${(data.topLongShortRatio.longAccount * 100).toFixed(0)}% des top traders sont long`)
    } else if (data.topLongShortRatio.shortAccount > 0.65) {
      score -= 1
      reasons.push(`${(data.topLongShortRatio.shortAccount * 100).toFixed(0)}% des top traders sont short`)
    }
  }

  // Global retail ratio (contrarian)
  if (data.globalRatio) {
    if (data.globalRatio.longAccount > 0.7) {
      score -= 0.5
      reasons.push('Retail massivement long — signal contrarian bearish')
    } else if (data.globalRatio.shortAccount > 0.7) {
      score += 0.5
      reasons.push('Retail massivement short — signal contrarian bullish')
    }
  }

  // Whale activity
  if (data.whaleTransactions.length > 0) {
    const buyWhales = data.whaleTransactions.filter((t) => !t.isBuyerMaker)
    const sellWhales = data.whaleTransactions.filter((t) => t.isBuyerMaker)
    const buyVolume = buyWhales.reduce((s, t) => s + t.quoteQty, 0)
    const sellVolume = sellWhales.reduce((s, t) => s + t.quoteQty, 0)

    if (buyVolume > sellVolume * 1.5) {
      score += 1
      reasons.push('Accumulation whale detectee')
    } else if (sellVolume > buyVolume * 1.5) {
      score -= 1
      reasons.push('Distribution whale detectee')
    }
  }

  // Order book walls
  const { bids, asks } = data.orderBookWalls
  const totalBidWalls = bids.reduce((s, b) => s + b.total, 0)
  const totalAskWalls = asks.reduce((s, a) => s + a.total, 0)

  if (totalBidWalls > totalAskWalls * 2) {
    score += 0.5
    reasons.push('Murs d\'achat massifs — support fort')
  } else if (totalAskWalls > totalBidWalls * 2) {
    score -= 0.5
    reasons.push('Murs de vente massifs — resistance forte')
  }

  const confidence = Math.min(Math.abs(score) * 20, 100)

  return {
    signal: score > 0.5 ? 'BULLISH' : score < -0.5 ? 'BEARISH' : 'NEUTRAL',
    confidence: Math.round(confidence),
    reasons,
  }
}
