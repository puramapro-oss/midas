'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, Brain, ChevronDown, Clock, Filter, Minus, RefreshCw, Search, ShieldCheck, TrendingDown, TrendingUp } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/Card'
import Badge from '@/components/ui/Badge'
import { parseSignalsPayload, type DisplaySignal, type SignalDirection, type SignalFreshness } from './signal-contract'

type FilterDirection = 'all' | SignalDirection
type FilterFreshness = 'all' | SignalFreshness
interface SignalsSnapshot { signals: DisplaySignal[]; rejected: number; receivedAt: number }

const directionConfig = {
  BUY: { label: 'Biais haussier', short: 'HAUSSIER', bg: 'bg-emerald-500/10', text: 'text-emerald-300', border: 'border-emerald-500/20', icon: TrendingUp },
  SELL: { label: 'Biais baissier', short: 'BAISSIER', bg: 'bg-red-500/10', text: 'text-red-300', border: 'border-red-500/20', icon: TrendingDown },
  HOLD: { label: 'Biais neutre', short: 'NEUTRE', bg: 'bg-white/[0.06]', text: 'text-white/60', border: 'border-white/[0.08]', icon: Minus },
} satisfies Record<SignalDirection, { label: string; short: string; bg: string; text: string; border: string; icon: typeof TrendingUp }>

const freshnessConfig = {
  active: { label: 'Observation active', color: 'text-emerald-300' },
  expired: { label: 'Observation expirée', color: 'text-white/45' },
  unknown: { label: 'Fraîcheur inconnue', color: 'text-amber-300' },
} satisfies Record<SignalFreshness, { label: string; color: string }>

const agentLabels: Record<string, string> = { market_data: 'Marché', technical: 'Technique', sentiment: 'Sentiment', onchain: 'On-chain', macro: 'Macro', defi: 'DeFi' }

function readError(status: number): string {
  if (status === 401) return 'Votre session a expiré. Reconnectez-vous avant de relire les observations.'
  if (status === 403) return 'Cette lecture n’est pas autorisée pour votre session.'
  if (status === 429) return 'Trop de demandes rapprochées. Patientez avant de réessayer.'
  return 'Les observations ne sont pas disponibles pour le moment. Aucun résultat vide n’est supposé.'
}

function formatNumber(value: number | null): string {
  return value === null ? 'Non disponible' : new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 8 }).format(value)
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
}

export default function SignalsPage() {
  const [snapshot, setSnapshot] = useState<SignalsSnapshot | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [filterDirection, setFilterDirection] = useState<FilterDirection>('all')
  const [filterFreshness, setFilterFreshness] = useState<FilterFreshness>('all')
  const [expandedSignal, setExpandedSignal] = useState<string | null>(null)
  const activeRequest = useRef<AbortController | null>(null)

  const loadSignals = useCallback(async () => {
    if (activeRequest.current) return
    const controller = new AbortController()
    activeRequest.current = controller
    setLoading(true)
    setError(null)
    setSnapshot(null)
    try {
      const response = await fetch('/api/signals', { headers: { Accept: 'application/json' }, signal: controller.signal })
      if (!response.ok) throw new Error(`http_${response.status}`)
      const parsed = parseSignalsPayload(await response.json())
      if (!controller.signal.aborted) setSnapshot({ ...parsed, receivedAt: Date.now() })
    } catch (cause) {
      if (controller.signal.aborted) return
      const status = cause instanceof Error && cause.message.startsWith('http_') ? Number(cause.message.slice(5)) : 0
      setError(status ? readError(status) : 'La réponse reçue est illisible ou le réseau est indisponible. Réessayez sans interpréter cet état comme une absence de signal.')
    } finally {
      if (activeRequest.current === controller) activeRequest.current = null
      if (!controller.signal.aborted) setLoading(false)
    }
  }, [])

  useEffect(() => {
    let disposed = false
    queueMicrotask(() => { if (!disposed) void loadSignals() })
    return () => { disposed = true; activeRequest.current?.abort(); activeRequest.current = null }
  }, [loadSignals])

  const filtered = useMemo(() => {
    const normalizedSearch = search.trim().toLocaleLowerCase('fr')
    return (snapshot?.signals ?? []).filter((signal) => {
      if (normalizedSearch && !signal.pair.toLocaleLowerCase('fr').includes(normalizedSearch)) return false
      if (filterDirection !== 'all' && signal.direction !== filterDirection) return false
      if (filterFreshness !== 'all' && signal.freshness !== filterFreshness) return false
      return true
    })
  }, [filterDirection, filterFreshness, search, snapshot])

  const averageConfidence = snapshot?.signals.length ? Math.round(snapshot.signals.reduce((sum, signal) => sum + signal.confidence, 0) / snapshot.signals.length) : null

  return (
    <div className="space-y-6" aria-busy={loading}>
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <Badge variant="info" size="sm">ANALYSE</Badge>
            <span className="rounded-full border border-white/[0.08] bg-white/[0.03] px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-white/45">Lecture seule</span>
          </div>
          <h1 className="text-2xl font-bold text-[var(--text-primary)]" style={{ fontFamily: 'var(--font-orbitron)' }} data-testid="signals-page-title">Observations des agents</h1>
          <p className="mt-1 max-w-3xl text-sm leading-relaxed text-[var(--text-secondary)]">Jusqu’à 20 observations analytiques actives récentes. Elles servent à comprendre un contexte de marché : ce ne sont ni une décision personnelle, ni une promesse, ni un ordre.</p>
        </div>
        <button type="button" data-testid="signals-refresh" onClick={() => void loadSignals()} disabled={loading} className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl border border-white/[0.1] bg-white/[0.04] px-4 text-sm font-medium text-white/75 transition-colors hover:border-[#FFD700]/40 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFD700] disabled:cursor-not-allowed disabled:opacity-45">
          <RefreshCw aria-hidden="true" className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />{loading ? 'Lecture…' : 'Actualiser'}
        </button>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <div className="flex gap-3 rounded-2xl border border-sky-400/20 bg-sky-400/[0.06] p-4"><Brain aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-sky-300" /><div><p className="text-sm font-semibold text-sky-100">Éducation et analyse</p><p className="mt-1 text-xs leading-relaxed text-white/55">Les scores et confiances affichés sont heuristiques, non calibrés, et doivent rester explicables par les données reçues.</p></div></div>
        <div className="flex gap-3 rounded-2xl border border-amber-400/20 bg-amber-400/[0.06] p-4"><ShieldCheck aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-amber-300" /><div><p className="text-sm font-semibold text-amber-100">Aucune exécution depuis cette vue</p><p className="mt-1 text-xs leading-relaxed text-white/55">Cette interface ne lance ni simulation, ni trading réel. Elle n’affiche jamais une observation comme un ordre exécuté.</p></div></div>
      </div>

      {error && <div role="alert" className="flex flex-col gap-3 rounded-2xl border border-red-400/25 bg-red-500/[0.07] p-4 sm:flex-row sm:items-center sm:justify-between"><div className="flex min-w-0 gap-3"><AlertTriangle aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-red-300" /><p className="text-sm leading-relaxed text-red-100">{error}</p></div><button type="button" onClick={() => void loadSignals()} className="min-h-11 shrink-0 rounded-xl border border-red-300/25 px-4 text-sm font-semibold text-red-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-300">Réessayer</button></div>}

      {loading && <div role="status" aria-live="polite" className="rounded-2xl border border-white/[0.08] bg-white/[0.025] p-6"><div className="flex items-center gap-3 text-sm text-white/65"><RefreshCw aria-hidden="true" className="h-4 w-4 animate-spin" />Lecture authentifiée des observations…</div><div aria-hidden="true" className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{[0, 1, 2, 3].map((item) => <div key={item} className="h-20 animate-pulse rounded-xl bg-white/[0.045]" />)}</div></div>}

      {snapshot && !loading && <>
        {snapshot.rejected > 0 && <div role="status" className="rounded-xl border border-amber-400/20 bg-amber-400/[0.05] px-4 py-3 text-xs leading-relaxed text-amber-100">{snapshot.rejected} observation{snapshot.rejected > 1 ? 's' : ''} illisible{snapshot.rejected > 1 ? 's' : ''} écartée{snapshot.rejected > 1 ? 's' : ''}. Aucun chiffre de remplacement n’a été inventé.</div>}

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4" aria-label="Statistiques des observations reçues">
          {[
            { label: 'Observations', value: String(snapshot.signals.length), color: 'text-[var(--text-primary)]' },
            { label: 'Haussières', value: String(snapshot.signals.filter((signal) => signal.direction === 'BUY').length), color: 'text-emerald-300' },
            { label: 'Baissières', value: String(snapshot.signals.filter((signal) => signal.direction === 'SELL').length), color: 'text-red-300' },
            { label: 'Confiance moy.', value: averageConfidence === null ? '—' : `${averageConfidence}%`, color: 'text-[#FFD700]' },
          ].map((stat) => <Card key={stat.label}><CardContent className="p-4 text-center"><p className="mb-1 text-xs text-white/45">{stat.label}</p><p className={`text-xl font-bold ${stat.color}`} style={{ fontFamily: 'var(--font-jetbrains-mono)' }}>{stat.value}</p></CardContent></Card>)}
        </div>

        <div className="flex flex-col gap-3 lg:flex-row">
          <div className="relative flex-1"><Search aria-hidden="true" className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-white/35" /><input aria-label="Rechercher une paire" type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Rechercher une paire" data-testid="signals-search" className="h-11 w-full rounded-xl border border-white/[0.08] bg-white/[0.03] pl-10 pr-4 text-sm text-white placeholder:text-white/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFD700]" /></div>
          <div className="grid grid-cols-1 gap-2 min-[380px]:grid-cols-2">
            <select aria-label="Filtrer par biais" value={filterDirection} onChange={(event) => setFilterDirection(event.target.value as FilterDirection)} data-testid="filter-direction" className="h-11 min-w-0 rounded-xl border border-white/[0.08] bg-[#111725] px-3 text-sm text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFD700]"><option value="all">Tous les biais</option><option value="BUY">Haussier</option><option value="SELL">Baissier</option><option value="HOLD">Neutre</option></select>
            <select aria-label="Filtrer par fraîcheur" value={filterFreshness} onChange={(event) => setFilterFreshness(event.target.value as FilterFreshness)} data-testid="filter-freshness" className="h-11 min-w-0 rounded-xl border border-white/[0.08] bg-[#111725] px-3 text-sm text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFD700]"><option value="all">Toute fraîcheur</option><option value="active">Active</option><option value="expired">Expirée</option><option value="unknown">Inconnue</option></select>
          </div>
        </div>

        <p className="text-xs text-white/40">Lecture reçue à {new Intl.DateTimeFormat('fr-FR', { timeStyle: 'medium' }).format(snapshot.receivedAt)} · actualisation manuelle uniquement</p>

        <div className="space-y-3" data-testid="signals-list">
          {filtered.map((signal) => {
            const visual = directionConfig[signal.direction]
            const DirectionIcon = visual.icon
            const isExpanded = expandedSignal === signal.id
            const detailId = `signal-detail-${signal.id.replace(/[^a-zA-Z0-9_-]/g, '-')}`
            return <Card key={signal.id}>
              <button type="button" onClick={() => setExpandedSignal(isExpanded ? null : signal.id)} aria-expanded={isExpanded} aria-controls={detailId} className="w-full rounded-2xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#FFD700]" data-testid={`signal-row-${signal.id}`}><CardContent className="p-4"><div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><div className="flex min-w-0 flex-wrap items-center gap-2.5"><span className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 ${visual.bg} ${visual.border}`}><DirectionIcon aria-hidden="true" className={`h-3.5 w-3.5 ${visual.text}`} /><span className={`text-[11px] font-bold ${visual.text}`}>{visual.short}</span></span><span className="min-w-0 break-all text-sm font-semibold text-[var(--text-primary)]">{signal.pair}</span><Badge variant="info" size="sm">{signal.timeframe}</Badge></div><div className="flex flex-wrap items-center gap-x-4 gap-y-2 sm:justify-end"><span className="text-xs text-white/65">Confiance heuristique <strong className="font-mono text-white/85">{signal.confidence}%</strong></span><span className={`text-xs ${freshnessConfig[signal.freshness].color}`}>{freshnessConfig[signal.freshness].label}</span><ChevronDown aria-hidden="true" className={`h-4 w-4 text-white/45 transition-transform ${isExpanded ? 'rotate-180' : ''}`} /></div></div></CardContent></button>

              {isExpanded && <div id={detailId} className="border-t border-white/[0.06]"><CardContent className="space-y-5 p-4">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-white/50"><span className="inline-flex items-center gap-1.5"><Clock aria-hidden="true" className="h-3.5 w-3.5" />{formatDate(signal.createdAt)}</span>{signal.exchange && <span>Source marché : {signal.exchange}</span>}</div>
                <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">{[['Niveau observé', formatNumber(signal.entryPrice)], ['Seuil de risque', formatNumber(signal.stopLoss)], ['Objectif théorique', formatNumber(signal.takeProfit)], ['Ratio risque/rendement', formatNumber(signal.riskRewardRatio)]].map(([label, value]) => <div key={label} className="min-w-0 rounded-xl bg-white/[0.025] p-3"><dt className="text-[10px] uppercase tracking-wide text-white/40">{label}</dt><dd className="mt-1 break-all font-mono text-sm text-white/80">{value}</dd></div>)}</dl>
                <div className="grid gap-4 lg:grid-cols-2"><div><p className="text-[10px] uppercase tracking-wide text-white/40">Méthode enregistrée</p><p className="mt-1 text-sm leading-relaxed text-white/70">{signal.strategy ?? 'Non renseignée'}</p></div><div><p className="text-[10px] uppercase tracking-wide text-white/40">Explication enregistrée</p><p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-white/70">{signal.reasoning ?? 'Aucune explication disponible.'}</p></div></div>
                <div><div className="mb-2 flex items-center gap-2"><Brain aria-hidden="true" className="h-4 w-4 text-[#FFD700]" /><p className="text-[10px] uppercase tracking-wide text-white/40">Contributions publiques reçues ({signal.agents.length}/6)</p></div>{signal.agents.length ? <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{signal.agents.map((agent) => { const agentVisual = directionConfig[agent.direction]; return <div key={agent.agent} className="min-w-0 rounded-xl border border-white/[0.06] bg-white/[0.02] p-3"><div className="flex flex-wrap items-center justify-between gap-2"><span className="text-xs font-medium text-white/75">{agentLabels[agent.agent]}</span><span className={`text-[10px] font-bold ${agentVisual.text}`}>{agentVisual.label} · {agent.confidence}%</span></div>{agent.reasoning && <p className="mt-2 whitespace-pre-wrap text-xs leading-relaxed text-white/50">{agent.reasoning}</p>}</div>})}</div> : <p className="text-xs leading-relaxed text-white/45">Aucune contribution publique exploitable n’est jointe à cette observation. L’absence n’est pas remplacée par un vote supposé.</p>}</div>
              </CardContent></div>}
            </Card>
          })}

          {filtered.length === 0 && <div className="py-14 text-center"><Filter aria-hidden="true" className="mx-auto mb-3 h-8 w-8 text-white/25" /><p className="text-sm text-[var(--text-secondary)]">{snapshot.signals.length === 0 ? 'Aucune observation active n’a été renvoyée par le serveur.' : 'Aucune observation reçue ne correspond à ces filtres.'}</p><p className="mx-auto mt-2 max-w-xl text-xs leading-relaxed text-white/40">Cet état ne signifie pas que le marché est sans risque et ne déclenche aucune action.</p></div>}
        </div>
      </>}
    </div>
  )
}
