'use client';

import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Bot,
  Activity,
  AlertCircle,
  CheckCircle2,
  XCircle,
  RefreshCw,
  Loader2,
  Play,
  Brain,
  TrendingUp,
  Coins,
  Database,
  Shield,
  BarChart3,
  Globe2,
  Sparkles,
} from 'lucide-react';
import { Card, CardContent } from '@/components/ui/Card';
import Badge from '@/components/ui/Badge';
import AIDisclosure from '@/lib/legal/components/AIDisclosure';
import { useAgentStatus } from './use-agent-status';
import { signalFreshness } from './status-contract';

const AGENT_META: Record<string, { icon: React.ElementType; label: string; color: string }> = {
  master: { icon: Brain, label: 'Maître', color: 'text-amber-400' },
  market_data: { icon: BarChart3, label: 'Market Data', color: 'text-cyan-400' },
  technical: { icon: TrendingUp, label: 'Technique', color: 'text-blue-400' },
  sentiment: { icon: Sparkles, label: 'Sentiment', color: 'text-pink-400' },
  onchain: { icon: Database, label: 'On-Chain', color: 'text-purple-400' },
  macro: { icon: Globe2, label: 'Macro', color: 'text-emerald-400' },
  defi: { icon: Coins, label: 'DeFi', color: 'text-amber-300' },
  risk: { icon: Shield, label: 'Risk', color: 'text-red-400' },
  memory: { icon: Database, label: 'Mémoire', color: 'text-indigo-400' },
  execution: { icon: Activity, label: 'Execution', color: 'text-green-400' },
};

export default function AgentsPage() {
  const { agents, signals, loading, verified, now, fetchStatus, error: statusError } = useAgentStatus();
  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  const runAgents = async () => {
    if (request.current && !request.current.signal.aborted) return;
    const controller = new AbortController(); request.current = controller;
    setRunning(true);
    try {
      const res = await fetch('/api/agents/run', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ pair: 'BTC/USDT' }),
        signal: controller.signal,
      });
      if (!res.ok) {
        if (!controller.signal.aborted) setRunError(`Cycle non confirmé (HTTP ${res.status}). Aucune relance automatique. Relire les observations avant toute nouvelle demande.`);
      } else {
        const j = await res.json();
        if (!controller.signal.aborted) setRunError(j.publication === 'confirmed' ? null : 'Publication inconnue. Relire les observations, ne pas relancer automatiquement.');
      }
      if (!controller.signal.aborted) await fetchStatus();
    } catch {
      if (!controller.signal.aborted) setRunError('Résultat du cycle inconnu. Aucune relance automatique.');
    } finally {
      if (!controller.signal.aborted) { setRunning(false); request.current = null; }
    }
  };
  const error = runError ?? statusError;
  const runningCount = agents.filter((a) => a.status === 'running' && now - a.last_beat_ms < 60_000).length;

  return (
    <div className="space-y-6 p-4 md:p-6" data-testid="agents-page">
      <motion.div
        initial={{ opacity: 0, y: -10 }}
        animate={{ opacity: 1, y: 0 }}
        className="flex flex-col md:flex-row md:items-center md:justify-between gap-3"
      >
        <div>
          <h1 className="text-2xl md:text-3xl font-bold text-white flex items-center gap-3">
            <Bot className="text-amber-400" />
            Agents IA
          </h1>
          <p className="text-white/60 text-sm mt-1">
            Observations pédagogiques des agents. Disponibilité et fraîcheur vérifiées séparément.
          </p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={fetchStatus}
            disabled={loading}
            data-testid="agents-refresh"
            aria-label="Relire le statut des agents"
            className="flex items-center gap-2 px-4 py-2 bg-white/5 hover:bg-white/10 border border-white/10 rounded-xl text-white/80 transition disabled:opacity-50"
          >
            {loading ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
          </button>
          <button
            onClick={runAgents}
            disabled={running}
            data-testid="agents-run"
            className="flex items-center gap-2 px-4 py-2 bg-amber-500 hover:bg-amber-400 text-black font-medium rounded-xl transition disabled:opacity-50"
          >
            {running ? <Loader2 className="size-4 animate-spin" /> : <Play className="size-4" />}
            Lancer cycle
          </button>
        </div>
      </motion.div>

      <AIDisclosure
        appName="MIDAS"
        extra="Ce n'est pas un conseil personnalisé : MIDAS n'est ni CIF (conseiller en investissement financier) ni PSAN (prestataire de services sur actifs numériques)."
        className="text-[11px] text-white/70 border border-white/[0.06] bg-white/[0.02] rounded-xl px-4 py-2.5"
      />

      {error && (
        <div role="alert" className="flex items-start gap-3 p-4 rounded-xl border border-red-500/30 bg-red-500/5">
          <AlertCircle className="size-5 text-red-400 flex-shrink-0 mt-0.5" />
          <div className="text-sm text-red-100/80">{error}</div>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card>
          <CardContent className="p-5">
            <div className="text-white/60 text-xs uppercase">Agents actifs</div>
            <div className="mt-2 text-3xl font-bold text-emerald-400" data-testid="agents-running">
              {verified ? `${runningCount} / ${agents.length}` : 'Indisponible'}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <div className="text-white/60 text-xs uppercase">Observations enregistrées</div>
            <div className="mt-2 text-3xl font-bold text-white">{verified ? signals.length : 'Indisponible'}</div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <div className="text-white/60 text-xs uppercase">Dernière observation</div>
            <div className="mt-2 text-3xl font-bold text-amber-400">
              {signals[0] ? `${Math.round((now - signals[0].ts) / 1000)}s` : '—'}
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3" data-testid="agents-grid">
        {agents.map((a) => {
          const meta = AGENT_META[a.name] ?? { icon: Bot, label: a.name, color: 'text-white' };
          const Icon = meta.icon;
          return (
            <Card key={a.name} className="min-w-0">
              <CardContent className="p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    <div className={`shrink-0 p-2 rounded-lg bg-white/5 ${meta.color}`}>
                      <Icon className="size-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-white font-semibold [overflow-wrap:anywhere]">{meta.label}</div>
                      <div className="text-xs text-white/70 [overflow-wrap:anywhere]">{a.name}</div>
                    </div>
                  </div>
                  {a.status === 'running' && now - a.last_beat_ms < 60_000 ? (
                    <Badge variant="success" className="shrink-0">
                      <CheckCircle2 className="size-3 mr-1 inline" /> ACTIF
                    </Badge>
                  ) : a.status === 'error' ? (
                    <Badge variant="danger" className="shrink-0">
                      <XCircle className="size-3 mr-1 inline" /> ERREUR
                    </Badge>
                  ) : a.status === 'safe_mode' ? (
                    <Badge variant="warning" className="shrink-0">SAFE</Badge>
                  ) : (
                    <Badge variant="default" className="shrink-0">STOPPÉ</Badge>
                  )}
                </div>
                <div className="mt-3 text-xs text-white/50">
                  {a.seconds_since_last_beat !== null
                    ? `Heartbeat il y a ${Math.max(0, Math.round((now - a.last_beat_ms) / 1000))}s`
                    : 'Aucun heartbeat'}
                </div>
                {a.last_error && (
                  <div className="mt-2 text-xs text-red-400 [overflow-wrap:anywhere]">{a.last_error}</div>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>

      <Card>
        <CardContent className="p-0 min-w-0">
          <h3 className="px-5 pt-5 pb-3 text-white font-semibold">Observations publiques</h3>
          {signals.length === 0 ? (
            <div className="px-5 pb-5 text-white/70 text-sm">
              {verified ? 'Aucune observation enregistrée dans cette lecture vérifiée.' : 'Observations indisponibles, leur absence n’est pas établie.'}
            </div>
          ) : (
            <div className="divide-y divide-white/5">
              {signals.slice(0, 10).map((s, i) => (
                <div key={i} className="px-5 py-3 hover:bg-white/[0.02]">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <div className="flex flex-wrap items-baseline gap-2 flex-1 basis-full sm:basis-auto min-w-0">
                      <Badge
                        className="shrink-0"
                        variant={
                          s.direction === 'bullish'
                            ? 'success'
                            : s.direction === 'bearish'
                              ? 'danger'
                              : 'default'
                        }
                      >
                        {s.direction.toUpperCase()}
                      </Badge>
                      <span className="min-w-0 max-w-full text-white/80 font-medium [overflow-wrap:anywhere]">{s.agent}</span>
                      {s.symbol && <span className="min-w-0 max-w-full text-white/70 text-xs [overflow-wrap:anywhere]">{s.symbol}</span>}
                    </div>
                    <span className="text-white/70 text-xs shrink-0">
                      {Math.round(s.confidence * 100)}% heuristique
                    </span>
                  </div>
                  <p className="text-white/60 text-xs mt-1 [overflow-wrap:anywhere]">{s.reasoning}</p>
                  <p className="text-white/60 text-xs mt-1">{signalFreshness(s, now)}. Confiance non calibrée.</p>
                  {s.data?.sources.map((source, index) => <p key={index} className="text-white/60 text-xs mt-1 [overflow-wrap:anywhere]">
                    Source : {source.source} · observation : {source.observed_at} · validité : {source.valid_until ?? 'inconnue'}
                  </p>)}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
