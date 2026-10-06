export type FilterTab = 'all' | 'gainers' | 'losers'
export type Volatility = 'Stable' | 'Modérée' | 'Volatil'

export interface MarketPair {
  symbol: string
  name: string
  price: number
  change24h: number
  volume: string
  volatility: Volatility
  sparklineData: number[]
}

export const volatilityBadgeVariant: Record<Volatility, 'info' | 'default' | 'gold'> = {
  Stable: 'info',
  Modérée: 'default',
  Volatil: 'gold',
}

export function volatilityFromChange(change24h: number): Volatility {
  const abs = Math.abs(change24h)
  if (abs < 1) return 'Stable'
  if (abs < 5) return 'Modérée'
  return 'Volatil'
}

// id CoinGecko -> {pair Binance, nom affiché} — doit matcher COIN_IDS de /api/market/prices
export const TRACKED_ASSETS: { geckoId: string; pair: string; name: string }[] = [
  { geckoId: 'bitcoin', pair: 'BTC/USDT', name: 'Bitcoin' },
  { geckoId: 'ethereum', pair: 'ETH/USDT', name: 'Ethereum' },
  { geckoId: 'solana', pair: 'SOL/USDT', name: 'Solana' },
  { geckoId: 'cardano', pair: 'ADA/USDT', name: 'Cardano' },
  { geckoId: 'polkadot', pair: 'DOT/USDT', name: 'Polkadot' },
  { geckoId: 'chainlink', pair: 'LINK/USDT', name: 'Chainlink' },
  { geckoId: 'avalanche-2', pair: 'AVAX/USDT', name: 'Avalanche' },
  { geckoId: 'polygon', pair: 'MATIC/USDT', name: 'Polygon' },
]

export interface CoinGeckoPriceEntry {
  usd: number
  usd_24h_change?: number
  usd_24h_vol?: number
}

export function formatVolume(vol: number): string {
  if (vol >= 1_000_000_000) return `${(vol / 1_000_000_000).toFixed(1)}B`
  if (vol >= 1_000_000) return `${(vol / 1_000_000).toFixed(1)}M`
  if (vol >= 1_000) return `${(vol / 1_000).toFixed(1)}K`
  return vol.toFixed(0)
}

export function formatPrice(price: number): string {
  if (price >= 1000) return price.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  if (price >= 1) return price.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  return price.toLocaleString('fr-FR', { minimumFractionDigits: 4, maximumFractionDigits: 4 })
}

export const filterTabs: { id: FilterTab; label: string }[] = [
  { id: 'all', label: 'Tous' },
  { id: 'gainers', label: 'Top Gainers' },
  { id: 'losers', label: 'Top Losers' },
]
