'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import { FlaskConical, RefreshCw, Loader2, Activity, Target, Trophy, AlertCircle, Plus } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/Card';
import Badge from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { useAuth } from '@/hooks/useAuth';
import PaperOpenForm from './PaperOpenForm';
import PaperTradesTable from './PaperTradesTable';
import { verifiedPaperClose } from './paper-close-receipt';
import { formatPaperDate, formatPaperNumber, paperReadError, parsePaperSnapshot, type PaperSnapshot } from './paper-view';

const PAGE_SIZE = 50;

export default function PaperTradingPage() {
  const { user, loading } = useAuth();
  if (loading && !user) return <p role="status">Vérification de la session…</p>;
  if (!user) return <p role="alert">Session expirée. <Link prefetch={false} href="/login" className="underline">Se reconnecter</Link></p>;
  // A different account must never inherit the previous account's data or draft.
  return <PaperWorkspace key={user.id} ownerId={user.id} />;
}

function PaperWorkspace({ ownerId }: { ownerId: string }) {
  const [snapshot, setSnapshot] = useState<PaperSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [closingId, setClosingId] = useState<string | null>(null);
  const [closeError, setCloseError] = useState<string | null>(null);
  const [uncertainIds, setUncertainIds] = useState<string[]>([]);
  const [stale, setStale] = useState(false);
  const offset = useRef(0);
  const generation = useRef(0);
  const readController = useRef<AbortController | null>(null);
  const closing = useRef(false);
  const closeController = useRef<AbortController | null>(null);
  const mounted = useRef(false);
  const toggleRef = useRef<HTMLButtonElement>(null);

  const fetchTrades = useCallback(async (nextOffset = offset.current) => {
    const request = ++generation.current;
    readController.current?.abort();
    const controller = new AbortController();
    readController.current = controller;
    const timer = setTimeout(() => controller.abort(), 20_000);
    offset.current = nextOffset;
    setLoading(true);
    setSnapshot(null);
    setError(null);
    setSessionExpired(false);
    try {
      const res = await fetch(`/api/paper/trades?offset=${nextOffset}&limit=${PAGE_SIZE}`, {
        signal: controller.signal, cache: 'no-store',
      });
      if (request !== generation.current || !mounted.current) return;
      if (!res.ok) {
        setSessionExpired(res.status === 401);
        throw new Error(paperReadError(res.status));
      }
      const parsed = parsePaperSnapshot(await res.json(), nextOffset, PAGE_SIZE);
      if (request !== generation.current || !mounted.current) return;
      setSnapshot(parsed);
      setUncertainIds((previous) => previous.filter((id) => !parsed.trades.some((trade) => trade.id === id && trade.status === 'closed')));
      setStale(false);
    } catch (cause) {
      if (request !== generation.current || !mounted.current) return;
      setError(cause instanceof Error && cause.message.startsWith('Historique') ? cause.message
        : cause instanceof Error && ['Session', 'Accès', 'Trop'].some((prefix) => cause.message.startsWith(prefix))
          ? cause.message : 'Connexion interrompue ou réponse illisible. Réessaie avec Actualiser.');
    } finally {
      clearTimeout(timer);
      if (mounted.current && request === generation.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    void fetchTrades();
    return () => { mounted.current = false; readController.current?.abort(); closeController.current?.abort(); };
  }, [fetchTrades]);

  useEffect(() => {
    if (!snapshot) return;
    const timer = setTimeout(() => setStale(true), 60_000);
    const onVisible = () => { if (document.visibilityState === 'visible') setStale(true); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { clearTimeout(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, [snapshot]);

  const handleClosePosition = async (id: string) => {
    if (closing.current || stale || !snapshot || uncertainIds.includes(id)) return;
    const expected = snapshot.trades.find(trade => trade.id === id && trade.status === 'open');
    if (!expected) return;
    closing.current = true;
    setClosingId(id);
    setCloseError(null);
    const controller = new AbortController();
    closeController.current = controller;
    const timer = setTimeout(() => controller.abort(), 20_000);
    try {
      const res = await fetch(`/api/paper/trades/${encodeURIComponent(id)}/close`, { method: 'POST', signal: controller.signal });
      if (!res.ok) throw new Error('unconfirmed');
      const json = await res.json();
      if (!verifiedPaperClose(json, ownerId, expected)) throw new Error('unconfirmed');
      if (!mounted.current) return;
      toast.success('Clôture simulée confirmée. Actualisation de l’historique…');
      await fetchTrades();
    } catch {
      if (!mounted.current) return;
      ++generation.current;
      readController.current?.abort();
      setLoading(false);
      setUncertainIds((previous) => [...previous, id]);
      setCloseError('Clôture non confirmée. Actualise l’historique pour vérifier son état avant toute autre action. Aucun P&L de clôture n’est confirmé.');
      setSnapshot(null);
    } finally {
      clearTimeout(timer);
      closeController.current = null;
      closing.current = false;
      if (mounted.current) setClosingId(null);
    }
  };

  const stats = !loading && !error ? snapshot?.stats : undefined;
  const actionError = uncertainIds.length > 0 ? closeError : null;
  const closeForm = () => { setShowForm(false); toggleRef.current?.focus(); };

  return (
    <div className="space-y-6 min-w-0" data-testid="paper-page">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold text-white flex items-center gap-3"><FlaskConical className="text-purple-400" />Paper Trading</h1>
          <p className="text-white/60 text-sm mt-1">Simulation sur observations de marché. Capital fictif, aucun ordre réel.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button ref={toggleRef} variant="primary" size="sm" icon={<Plus className="size-4" />}
            onClick={() => setShowForm((value) => !value)} aria-expanded={showForm} aria-controls="paper-form-panel" data-testid="paper-open-toggle">
            {showForm ? 'Masquer le formulaire' : 'Nouvelle position'}
          </Button>
          <button onClick={() => void fetchTrades()} disabled={loading || closingId !== null} data-testid="paper-refresh"
            className="flex items-center gap-2 px-4 py-2 bg-white/5 hover:bg-white/10 border border-white/10 rounded-xl text-white/80 transition disabled:opacity-50">
            {loading ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}Actualiser
          </button>
        </div>
      </div>
      <div id="paper-form-panel" hidden={!showForm}>
        <PaperOpenForm onClose={closeForm} onRecorded={() => { void fetchTrades(0); }} />
      </div>
      {(error || actionError) && <div role="alert" className="flex items-start gap-3 p-4 rounded-xl border border-amber-500/30 bg-amber-500/5 text-sm text-amber-100">
        <AlertCircle className="size-5 shrink-0" /><div>{error || actionError}
          {sessionExpired && <Link prefetch={false} href="/login" className="block underline mt-2">Se reconnecter</Link>}
        </div>
      </div>}
      {stale && <p role="status" className="text-sm text-amber-200">Données potentiellement périmées. Actualise avant de clôturer une position.</p>}
      <div className="grid grid-cols-1 min-[360px]:grid-cols-2 xl:grid-cols-4 gap-4" aria-busy={loading}>
        <Card><CardContent className="p-5">
          <div className="flex gap-2 text-white/60 text-xs uppercase"><Activity className="size-4" />Positions</div>
          <div className="mt-2 text-2xl font-bold break-words" data-testid="paper-stat-total">{stats?.total ?? '—'}</div>
          <div className="text-xs text-white/60 mt-1">{stats ? `${stats.open} ouvertes · historique complet vérifié` : 'Total indisponible'}</div>
        </CardContent></Card>
        <Card><CardContent className="p-5">
          <div className="flex gap-2 text-white/60 text-xs uppercase"><Target className="size-4" />Taux de réussite</div>
          <div className="mt-2 text-2xl font-bold" data-testid="paper-stat-winrate">{stats ? stats.winRate === null ? 'Indéfini' : `${formatPaperNumber(stats.winRate)} %` : '—'}</div>
          <div className="text-xs text-white/60 mt-1">{stats ? `${stats.wins} gains · ${stats.losses} pertes · ${stats.breakeven} à l’équilibre` : 'Clôtures uniquement'}</div>
        </CardContent></Card>
        <Card><CardContent className="p-5">
          <div className="flex gap-2 text-white/60 text-xs uppercase"><Trophy className="size-4" />P&L net réalisé</div>
          <div className={`mt-2 text-xl font-bold break-words ${stats && stats.totalPnl < 0 ? 'text-red-400' : 'text-white'}`} data-testid="paper-stat-pnl">
            {stats ? `${formatPaperNumber(stats.totalPnl, true)} USDT` : '—'}
          </div>
          <p className="text-xs text-white/60 mt-1">{stats ? `Frais de clôtures déjà inclus : ${formatPaperNumber(stats.totalFees)} USDT` : 'Montant indisponible'}</p>
        </CardContent></Card>
        <Card><CardContent className="p-5">
          <div className="text-white/60 text-xs uppercase">Mode</div><div className="mt-2"><Badge variant="info">SIMULATION</Badge></div>
          <p className="text-xs text-white/60 mt-1">Aucun P&L latent estimé</p>
        </CardContent></Card>
      </div>
      {loading && <p role="status" className="text-sm text-white/70">Chargement de l’historique…</p>}
      {snapshot && !loading && !error && <>
        <p className="text-xs text-white/60">Lecture au {formatPaperDate(snapshot.scope.asOf)}. Les pages sont relues séparément ; les données peuvent évoluer entre deux pages.</p>
        <PaperTradesTable trades={snapshot.trades} total={snapshot.stats.total} loading={false} closingId={closingId}
          actionsDisabled={stale || uncertainIds.length > 0} onClose={handleClosePosition} />
        <nav aria-label="Pagination de l’historique" className="flex flex-wrap items-center justify-between gap-3 text-sm">
          <button className="rounded-lg border border-white/20 px-4 py-2 disabled:opacity-50" disabled={closingId !== null || snapshot.pagination.offset === 0}
            onClick={() => void fetchTrades(Math.max(0, snapshot.pagination.offset - PAGE_SIZE))}>Précédent</button>
          <span>{snapshot.pagination.returned} positions affichées sur {snapshot.pagination.total} · page {Math.floor(snapshot.pagination.offset / PAGE_SIZE) + 1}</span>
          <button className="rounded-lg border border-white/20 px-4 py-2 disabled:opacity-50" disabled={closingId !== null || !snapshot.pagination.hasMore}
            onClick={() => void fetchTrades(snapshot.pagination.offset + PAGE_SIZE)}>Suivant</button>
        </nav>
      </>}
      <p className="text-xs text-white/60 text-center">Frais simulés en USDT. Aucun montant en dollars ou en euros n’est déduit de ces données.</p>
    </div>
  );
}
