'use client';

import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { toast } from 'sonner';
import { FlaskConical, RefreshCw, Loader2, Activity, Target, Trophy, AlertCircle, Plus } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/Card';
import Badge from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import PaperOpenForm from './PaperOpenForm';
import PaperTradesTable, { type PaperTrade } from './PaperTradesTable';

interface Stats {
  total: number;
  open: number;
  closed: number;
  wins: number;
  losses: number;
  winRate: number;
  totalPnl: number;
}

const EMPTY_STATS: Stats = { total: 0, open: 0, closed: 0, wins: 0, losses: 0, winRate: 0, totalPnl: 0 };

export default function PaperTradingPage() {
  const [trades, setTrades] = useState<PaperTrade[]>([]);
  const [stats, setStats] = useState<Stats>(EMPTY_STATS);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [closingId, setClosingId] = useState<string | null>(null);

  const fetchTrades = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/paper/trades');
      if (res.status === 401) {
        setError('Tu dois être connecté pour voir tes trades simulés.');
        setTrades([]);
        setStats(EMPTY_STATS);
        return;
      }
      const json = await res.json();
      setTrades(json.trades ?? []);
      setStats(json.stats ?? EMPTY_STATS);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur de chargement');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    queueMicrotask(() => fetchTrades());
  }, []);

  const handleClosePosition = async (id: string) => {
    setClosingId(id);
    try {
      const res = await fetch(`/api/paper/trades/${id}/close`, { method: 'POST' });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json.error ?? 'Erreur de clôture');
        return;
      }
      const pnl = Number(json.trade?.pnl ?? 0);
      toast[pnl >= 0 ? 'success' : 'error'](
        `Position clôturée : ${pnl >= 0 ? '+' : ''}${pnl.toFixed(2)}$`
      );
      await fetchTrades();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Erreur de connexion');
    } finally {
      setClosingId(null);
    }
  };

  return (
    <div className="space-y-6 p-4 md:p-6" data-testid="paper-page">
      <motion.div
        initial={{ opacity: 0, y: -10 }}
        animate={{ opacity: 1, y: 0 }}
        className="flex flex-col md:flex-row md:items-center md:justify-between gap-3"
      >
        <div>
          <h1 className="text-2xl md:text-3xl font-bold text-white flex items-center gap-3">
            <FlaskConical className="text-purple-400" />
            Paper Trading
          </h1>
          <p className="text-white/60 text-sm mt-1">
            Trade simulé avec prix réels — Aucun argent réel risqué.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="primary"
            size="sm"
            icon={<Plus className="size-4" />}
            onClick={() => setShowForm((v) => !v)}
            data-testid="paper-open-toggle"
          >
            Nouvelle position
          </Button>
          <button
            onClick={fetchTrades}
            disabled={loading}
            data-testid="paper-refresh"
            className="flex items-center gap-2 px-4 py-2 bg-white/5 hover:bg-white/10 border border-white/10 rounded-xl text-white/80 transition disabled:opacity-50"
          >
            {loading ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
            Actualiser
          </button>
        </div>
      </motion.div>

      {showForm && (
        <PaperOpenForm onClose={() => setShowForm(false)} onOpened={fetchTrades} />
      )}

      {error && (
        <div className="flex items-start gap-3 p-4 rounded-xl border border-amber-500/30 bg-amber-500/5">
          <AlertCircle className="size-5 text-amber-400 flex-shrink-0 mt-0.5" />
          <div className="text-sm text-amber-100/80">{error}</div>
        </div>
      )}

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card>
          <CardContent className="p-5">
            <div className="flex items-center gap-2 text-white/60 text-xs uppercase tracking-wide">
              <Activity className="size-4" /> Total
            </div>
            <div className="mt-2 text-2xl md:text-3xl font-bold text-white" data-testid="paper-stat-total">
              {stats.total}
            </div>
            <div className="text-xs text-white/40 mt-1">{stats.open} ouverts</div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <div className="flex items-center gap-2 text-white/60 text-xs uppercase tracking-wide">
              <Target className="size-4" /> Win Rate
            </div>
            <div className="mt-2 text-2xl md:text-3xl font-bold text-emerald-400" data-testid="paper-stat-winrate">
              {stats.winRate.toFixed(0)}%
            </div>
            <div className="text-xs text-white/40 mt-1">
              {stats.wins}W / {stats.losses}L
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <div className="flex items-center gap-2 text-white/60 text-xs uppercase tracking-wide">
              <Trophy className="size-4" /> P&L Total
            </div>
            <div
              className={`mt-2 text-2xl md:text-3xl font-bold ${
                stats.totalPnl >= 0 ? 'text-emerald-400' : 'text-red-400'
              }`}
              data-testid="paper-stat-pnl"
            >
              {stats.totalPnl >= 0 ? '+' : ''}
              {stats.totalPnl.toFixed(2)}$
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <div className="flex items-center gap-2 text-white/60 text-xs uppercase tracking-wide">
              <FlaskConical className="size-4" /> Mode
            </div>
            <div className="mt-2">
              <Badge variant="info">SIMULATION</Badge>
            </div>
            <div className="text-xs text-white/40 mt-1">Capital fictif</div>
          </CardContent>
        </Card>
      </div>

      <PaperTradesTable trades={trades} loading={loading} closingId={closingId} onClose={handleClosePosition} />

      <p className="text-xs text-white/40 text-center">
        Le paper trading utilise les prix réels du marché avec frais simulés. Capital 100% fictif,
        aucun ordre réel n&apos;est jamais envoyé à un exchange.
      </p>
    </div>
  );
}
