'use client'

import { useEffect, useState, useCallback } from 'react'
import { motion } from 'framer-motion'
import { Search, AlertCircle, RefreshCw, Loader2 } from 'lucide-react'
import MarketsTable from './MarketsTable'
import {
  TRACKED_ASSETS,
  filterTabs,
  formatVolume,
  volatilityFromChange,
  type CoinGeckoPriceEntry,
  type FilterTab,
  type MarketPair,
} from './constants'

export default function MarketsPage() {
  const [search, setSearch] = useState('')
  const [activeFilter, setActiveFilter] = useState<FilterTab>('all')
  const [pairs, setPairs] = useState<MarketPair[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const loadMarkets = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch('/api/market/prices')
      const json = await res.json()
      if (!res.ok) {
        throw new Error(json.error ?? `Erreur ${res.status}`)
      }

      const prices: Record<string, CoinGeckoPriceEntry> = json.prices ?? {}

      const base = TRACKED_ASSETS.filter((asset) => prices[asset.geckoId]).map((asset) => {
        const entry = prices[asset.geckoId]
        const change24h = entry.usd_24h_change ?? 0
        return {
          symbol: asset.pair,
          name: asset.name,
          price: entry.usd,
          change24h,
          volume: formatVolume(entry.usd_24h_vol ?? 0),
          volatility: volatilityFromChange(change24h),
          sparklineData: [] as number[],
        }
      })

      setPairs(base)
      setLoading(false)

      // Sparklines : best-effort, par paire, ne bloque jamais l'affichage des prix
      const settled = await Promise.allSettled(
        base.map((p) =>
          fetch(`/api/market/candles?pair=${encodeURIComponent(p.symbol)}&timeframe=1h&limit=24`).then((r) => {
            if (!r.ok) throw new Error('candles unavailable')
            return r.json()
          })
        )
      )

      setPairs((current) =>
        current.map((p, i) => {
          const result = settled[i]
          if (result.status === 'fulfilled' && Array.isArray(result.value?.candles)) {
            const closes = result.value.candles.map((c: { close: number }) => c.close)
            return { ...p, sparklineData: closes }
          }
          return p
        })
      )
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur de chargement des marchés')
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    queueMicrotask(() => loadMarkets())
  }, [loadMarkets])

  const filtered = pairs
    .filter((pair) => {
      const matchesSearch =
        pair.symbol.toLowerCase().includes(search.toLowerCase()) ||
        pair.name.toLowerCase().includes(search.toLowerCase())

      if (!matchesSearch) return false
      if (activeFilter === 'gainers') return pair.change24h > 0
      if (activeFilter === 'losers') return pair.change24h < 0
      return true
    })
    .sort((a, b) => {
      if (activeFilter === 'gainers') return b.change24h - a.change24h
      if (activeFilter === 'losers') return a.change24h - b.change24h
      return 0
    })

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1
            className="text-2xl font-bold text-[var(--text-primary)]"
            style={{ fontFamily: 'var(--font-orbitron)' }}
            data-testid="markets-title"
          >
            Marches
          </h1>
          <p className="text-sm text-[var(--text-secondary)] mt-1">
            Suivez les marches en temps reel et identifiez les opportunites
          </p>
        </div>
        <button
          onClick={loadMarkets}
          disabled={loading}
          aria-label="Actualiser les prix du marché"
          data-testid="markets-refresh"
          className="flex items-center gap-2 px-3 py-2 bg-white/5 hover:bg-white/10 border border-white/10 rounded-xl text-white/80 text-sm transition disabled:opacity-50"
        >
          {loading ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
          <span className="hidden sm:inline">Actualiser</span>
        </button>
      </div>

      {error && (
        <div
          className="flex items-start gap-3 p-4 rounded-xl border border-amber-500/30 bg-amber-500/5"
          data-testid="markets-error"
        >
          <AlertCircle className="size-5 text-amber-400 flex-shrink-0 mt-0.5" />
          <div className="text-sm text-amber-100/80">
            Impossible de charger les prix du marché : {error}
            <button onClick={loadMarkets} className="ml-2 underline hover:text-amber-100">
              Réessayer
            </button>
          </div>
        </div>
      )}

      {/* Search + Filters */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-white/30" />
          <input aria-label="Rechercher une paire..."
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher une paire..."
            data-testid="markets-search"
            className="w-full h-11 pl-10 pr-4 rounded-xl border border-white/[0.08] bg-white/[0.03] text-white text-sm placeholder:text-white/30 focus:border-[#FFD700]/50 focus:shadow-[0_0_12px_rgba(255,215,0,0.15)] focus:outline-none transition-all"
          />
        </div>

        <div className="flex items-center gap-1 p-1 rounded-xl bg-white/[0.03] border border-white/[0.06]">
          {filterTabs.map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveFilter(tab.id)}
              data-testid={`filter-${tab.id}`}
              className={`relative px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                activeFilter === tab.id
                  ? 'text-[#0A0A0F]'
                  : 'text-white/40 hover:text-white/60'
              }`}
            >
              {activeFilter === tab.id && (
                <motion.div
                  layoutId="market-filter"
                  className="absolute inset-0 rounded-lg bg-[#FFD700] shadow-[0_0_12px_rgba(255,215,0,0.2)]"
                  transition={{ type: 'spring', stiffness: 400, damping: 25 }}
                />
              )}
              <span className="relative">{tab.label}</span>
            </button>
          ))}
        </div>
      </div>

      <MarketsTable pairs={filtered} loading={loading} />
    </div>
  )
}
