'use client'

import { useEffect, useState, useCallback, useRef } from 'react'
import { motion } from 'framer-motion'
import { Search, AlertCircle, RefreshCw, Loader2 } from 'lucide-react'
import MarketsTable from './MarketsTable'
import {
  TRACKED_ASSETS,
  filterTabs,
  formatVolume,
  volatilityFromChange,
  type FilterTab,
  type MarketPair,
} from './constants'

export default function MarketsPage() {
  const [search, setSearch] = useState('')
  const [activeFilter, setActiveFilter] = useState<FilterTab>('all')
  const [pairs, setPairs] = useState<MarketPair[]>([])
  const [loading, setLoading] = useState(true)
  const requestRef = useRef<AbortController | null>(null)
  const [asOf, setAsOf] = useState<string | null>(null)
  const [stale, setStale] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const loadMarkets = useCallback(async () => {
    requestRef.current?.abort()
    const controller = new AbortController()
    requestRef.current = controller
    const timer = setTimeout(() => controller.abort(), 20_000)
    setLoading(true)
    setPairs([])
    setAsOf(null)
    setError(null)
    try {
      const res = await fetch('/api/market/prices', { signal: controller.signal, cache: 'no-store' })
      if (!res.ok) throw new Error(res.status === 429 ? 'Trop de requêtes. Réessaie dans un instant.' : res.status === 401 ? 'Session expirée.' : 'Service indisponible.')
      const json = await res.json()
      if (requestRef.current !== controller) return
      if (json?.source !== 'coingecko' || json.currency !== 'USD' || json.indicative !== true || !json.prices) throw new Error('Devise ou provenance non vérifiable.')
      const base = TRACKED_ASSETS.map((asset) => {
        const entry = json.prices[asset.geckoId]
        if (!entry || ![entry.usd, entry.usd_24h_change, entry.usd_24h_vol, entry.last_updated_at].every((n) => typeof n === 'number' && Number.isFinite(n))
          || entry.usd <= 0 || entry.usd_24h_vol < 0 || entry.last_updated_at * 1000 < Date.now() - 300_000 || entry.last_updated_at * 1000 > Date.now() + 5000) throw new Error('Observation absente, invalide ou périmée.')
        return { symbol: asset.pair.replace('/USDT', '/USD'), name: asset.name, price: entry.usd,
          change24h: entry.usd_24h_change, volume: formatVolume(entry.usd_24h_vol),
          volatility: volatilityFromChange(entry.usd_24h_change), sparklineData: [] as number[] }
      })
      setPairs(base)
      setAsOf(new Date(Math.min(...TRACKED_ASSETS.map((asset) => json.prices[asset.geckoId].last_updated_at)) * 1000).toISOString())
      setStale(false)
    } catch (e) {
      if (requestRef.current !== controller) return
      setError(controller.signal.aborted ? 'Délai de lecture dépassé.' : e instanceof Error ? e.message : 'Lecture indisponible.')
    } finally {
      clearTimeout(timer)
      if (requestRef.current === controller) setLoading(false)
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    queueMicrotask(() => { if (!cancelled) void loadMarkets() })
    return () => { cancelled = true; requestRef.current?.abort(); requestRef.current = null }
  }, [loadMarkets])
  useEffect(() => {
    if (!asOf) return
    const timer = setTimeout(() => setStale(true), Math.max(0, Date.parse(asOf) + 300_000 - Date.now()))
    return () => clearTimeout(timer)
  }, [asOf])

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
            Marchés
          </h1>
          <p className="text-sm text-[var(--text-secondary)] mt-1">
            Observations indicatives CoinGecko en USD. Aucun prix exécutable.
          </p>
        </div>
        <button
          onClick={() => void loadMarkets()}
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
          data-testid="markets-error" role="alert"
        >
          <AlertCircle className="size-5 text-amber-400 flex-shrink-0 mt-0.5" />
          <div className="text-sm text-amber-100/80">
            Impossible de charger les prix du marché : {error}
            <button onClick={() => void loadMarkets()} className="ml-2 underline hover:text-amber-100">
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
            className="w-full h-11 pl-10 pr-4 rounded-xl border border-white/[0.08] bg-white/[0.03] text-white text-sm placeholder:text-white/60 focus:border-[#FFD700]/50 focus:shadow-[0_0_12px_rgba(255,215,0,0.15)] focus:outline-none transition-all"
          />
        </div>

        <div className="flex items-center gap-1 p-1 rounded-xl bg-white/[0.03] border border-white/[0.06]">
          {filterTabs.map((tab) => (
            <button
              key={tab.id}
              aria-pressed={activeFilter === tab.id}
              onClick={() => setActiveFilter(tab.id)}
              data-testid={`filter-${tab.id}`}
              className={`relative px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                activeFilter === tab.id
                  ? 'text-[#0A0A0F]'
                  : 'text-white/70 hover:text-white'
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

      {asOf && <p className="text-xs text-white/60">{pairs.length}/{TRACKED_ASSETS.length} actifs couverts · observation la plus ancienne : {new Date(asOf).toLocaleString('fr-FR', { timeZone: 'UTC' })} UTC. Variation et volume sur 24 h ; courbe historique indisponible.</p>}
      {stale && <p role="status" className="text-sm text-amber-200">Observations périmées. Actualise pour obtenir une nouvelle lecture.</p>}
      {!error && <MarketsTable pairs={filtered} loading={loading} />}
    </div>
  )
}
