'use client'

import { useState, useEffect } from 'react'
import Link from 'next/link'
import { CheckCircle, XCircle, AlertCircle, RefreshCw, ArrowLeft, HelpCircle } from 'lucide-react'
import { parseStatusServices, summarizeStatusServices, type PublicServiceStatus } from '@/lib/status-contract'

export default function StatusPage() {
  const [services, setServices] = useState<PublicServiceStatus[]>([])
  const [loading, setLoading] = useState(true)
  const [lastChecked, setLastChecked] = useState<string>('')

  const checkStatus = async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/status', { cache: 'no-store' })
      setServices(parseStatusServices(await res.json()))
      setLastChecked(new Date().toLocaleTimeString('fr-FR'))
    } catch {
      setServices([{ name: 'API', status: 'unknown' }])
      setLastChecked(new Date().toLocaleTimeString('fr-FR'))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    queueMicrotask(() => checkStatus());
  }, [])

  const summary = summarizeStatusServices(services, loading)

  const statusConfig = {
    operational: { icon: CheckCircle, color: 'text-emerald-400', bg: 'bg-emerald-500/10', label: 'Opérationnel' },
    degraded: { icon: AlertCircle, color: 'text-[#FFD700]', bg: 'bg-[#FFD700]/10', label: 'Dégradé' },
    down: { icon: XCircle, color: 'text-red-400', bg: 'bg-red-500/10', label: 'Hors ligne' },
    unknown: { icon: HelpCircle, color: 'text-white/40', bg: 'bg-white/5', label: 'Non vérifié' },
  }
  const banner = {
    operational: { icon: CheckCircle, color: 'text-emerald-400', box: 'bg-emerald-500/10 border border-emerald-500/20', label: 'Tous les systèmes sont opérationnels' },
    degraded: { icon: AlertCircle, color: 'text-[#FFD700]', box: 'bg-[#FFD700]/10 border border-[#FFD700]/20', label: 'Performance dégradée' },
    down: { icon: XCircle, color: 'text-red-400', box: 'bg-red-500/10 border border-red-500/20', label: 'Incident en cours' },
    unknown: { icon: HelpCircle, color: 'text-white/50', box: 'bg-white/5 border border-white/10', label: 'Vérification incomplète' },
    checking: { icon: RefreshCw, color: 'text-white/50', box: 'bg-white/5 border border-white/10', label: 'Vérification en cours' },
  }[summary]
  const BannerIcon = banner.icon

  return (
    <main id="contenu-principal" tabIndex={-1} className="min-h-screen bg-[#0A0A0F] py-16 px-4 outline-none">
      <div className="max-w-2xl mx-auto space-y-8">
        <Link href="/" className="inline-flex items-center gap-2 text-sm text-white/40 hover:text-white/60 transition-colors">
          <ArrowLeft className="h-4 w-4" />
          Retour
        </Link>

        <div className="text-center">
          <h1 className="text-3xl font-bold text-white mb-2" style={{ fontFamily: 'var(--font-orbitron)' }} data-testid="status-title">
            Statut MIDAS
          </h1>
          <div className={`inline-flex items-center gap-2 px-4 py-2 rounded-full ${banner.box}`}>
            <BannerIcon className={`h-4 w-4 ${banner.color} ${summary === 'checking' ? 'animate-spin' : ''}`} />
            <span className={`text-sm font-medium ${banner.color}`}>{banner.label}</span>
          </div>
        </div>

        <div className="space-y-2" data-testid="services-list">
          {services.map((service) => {
            const config = statusConfig[service.status]
            return (
              <div
                key={service.name}
                className="flex items-center justify-between p-4 rounded-xl bg-white/[0.02] border border-white/[0.06]"
              >
                <div className="flex items-center gap-3">
                  <config.icon className={`h-4 w-4 ${config.color}`} />
                  <span className="text-sm font-medium text-white/80">{service.name}</span>
                </div>
                <div className="flex items-center gap-3">
                  {service.latency !== undefined && (
                    <span className="text-xs text-white/30" style={{ fontFamily: 'var(--font-jetbrains-mono)' }}>
                      {service.latency}ms
                    </span>
                  )}
                  <span className={`text-xs font-medium ${config.color}`}>{config.label}</span>
                </div>
              </div>
            )
          })}
        </div>

        <div className="flex items-center justify-between text-xs text-white/20">
          <span>Derniere verification : {lastChecked || '...'}</span>
          <button
            type="button"
            onClick={checkStatus}
            disabled={loading}
            aria-label="Actualiser le statut"
            className="flex items-center gap-1.5 text-white/30 hover:text-white/60 transition-colors disabled:opacity-50"
          >
            <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
            Actualiser
          </button>
        </div>
      </div>
    </main>
  )
}
