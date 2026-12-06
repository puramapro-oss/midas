'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import { FlaskConical, RefreshCw, Loader2, Activity, Target, Trophy, AlertCircle, Plus } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/Card';
import Badge from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { useAuth } from '@/hooks/useAuth';
import { useManualRetryAfter } from '@/hooks/useManualRetryAfter';
import PaperOpenForm from './PaperOpenForm';
import PaperTradesTable from './PaperTradesTable';
import { verifiedPaperClose } from './paper-close-receipt';
import { readPendingPaper, rememberPaperClose, forgetPaperClose } from './paper-pending';
import { formatPaperDate, formatPaperNumber, paperReadError, parsePaperSnapshot, type PaperSnapshot, type PaperTrade } from './paper-view';

const PAGE_SIZE = 50;

export default function PaperTradingPage() {
  const { user, session, loading } = useAuth();
  const currentSession = useRef(session);
  const [expiredToken, setExpiredToken] = useState<string | null>(null);
  useEffect(() => { currentSession.current = session; }, [session]);
  const confirmSession = useCallback(() => {
    const current = currentSession.current;
    // UI freshness guard only: server Auth/RLS still authorize every request.
    // Do not confirm a delayed receipt from an expired displayed session, even
    // when SDK timers were suspended (background tab/offline device).
    if (!current || !current.expires_at || current.expires_at * 1000 <= Date.now()) {
      setExpiredToken(current?.access_token ?? 'missing');
      return false;
    }
    return true;
  }, []);
  if (loading && !user) return <p role="status">Vérification de la session…</p>;
  if (!user || expiredToken === (session?.access_token ?? 'missing')) return <p role="alert">Session expirée. <Link prefetch={false} href="/login" className="underline">Se reconnecter</Link></p>;
  // A different account must never inherit the previous account's data or draft.
  return <PaperWorkspace key={user.id} ownerId={user.id} confirmSession={confirmSession} />;
}

function PaperWorkspace({ ownerId, confirmSession }: { ownerId: string; confirmSession: () => boolean }) {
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
  const pendingClose = useRef(new Map<string, PaperTrade>());
  const retryAfter = useManualRetryAfter();

  const fetchTrades = useCallback(async (nextOffset = offset.current, restoring = false) => {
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
      if (!restoring) {
        for (const trade of parsed.trades) {
          if (trade.status === 'closed' && pendingClose.current.has(trade.id)) {
            forgetPaperClose(ownerId, trade.id); pendingClose.current.delete(trade.id);
          }
        }
        setUncertainIds((previous) => previous.filter((id) => !parsed.trades.some((trade) => trade.id === id && trade.status === 'closed')));
      }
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
  }, [ownerId]);

  useEffect(() => {
    mounted.current = true;
    try {
      const saved = readPendingPaper(ownerId);
      pendingClose.current = new Map(saved.closes.map(trade => [trade.id, trade]));
      setUncertainIds(saved.closes.map(trade => trade.id));
      if (saved.closes.length) setCloseError('Clôture non confirmée. Vérifie manuellement le reçu conservé pour ce compte.');
      if (saved.open) setShowForm(true);
    } catch {
      setError('Reprise locale indisponible : intentions non vérifiables.');
      setLoading(false);
      return () => { mounted.current = false; readController.current?.abort(); closeController.current?.abort(); };
    }
    void fetchTrades(0, true);
    return () => { mounted.current = false; readController.current?.abort(); closeController.current?.abort(); };
  }, [fetchTrades, ownerId]);

  useEffect(() => {
    if (!snapshot) return;
    const timer = setTimeout(() => setStale(true), 60_000);
    const onVisible = () => { if (document.visibilityState === 'visible') setStale(true); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { clearTimeout(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, [snapshot]);

  const handleClosePosition = async (id: string, reconcile = false) => {
    if (closing.current || retryAfter.blocked()) return;
    if (!reconcile && (stale || !snapshot || uncertainIds.includes(id))) return;
    const expected = reconcile && uncertainIds.includes(id) ? pendingClose.current.get(id)
      : snapshot?.trades.find(trade => trade.id === id && trade.status === 'open');
    if (!expected) return;
    try { rememberPaperClose(ownerId, expected); }
    catch { setError('Reprise locale indisponible. Aucun POST de clôture envoyé.'); return; }
    pendingClose.current.set(id, expected);
    closing.current = true;
    setClosingId(id);
    setCloseError(null);
    const controller = new AbortController();
    closeController.current = controller;
    const timer = setTimeout(() => controller.abort(), 20_000);
    try {
      const res = await fetch(`/api/paper/trades/${encodeURIComponent(id)}/close`, { method: 'POST', signal: controller.signal });
      if (mounted.current) retryAfter.observe(res);
      if (!res.ok) throw new Error('unconfirmed');
      const json = await res.json();
      if (!verifiedPaperClose(json, ownerId, expected)) throw new Error('unconfirmed');
      if (!mounted.current || !confirmSession()) return;
      forgetPaperClose(ownerId, id);
      pendingClose.current.delete(id);
      setUncertainIds(previous => previous.filter(value => value !== id));
      toast.success('Clôture simulée confirmée. Actualisation de l’historique…');
      await fetchTrades();
    } catch {
      if (!mounted.current) return;
      ++generation.current;
      readController.current?.abort();
      setLoading(false);
      setUncertainIds((previous) => [...new Set([...previous, id])]);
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
    <div className="space-y-6 min-w-0" data-testid="paper-page" data-retry-delay={retryAfter.retry?.delay ?? ''} data-retry-not-before={retryAfter.retry?.notBefore ?? ''} data-retry-received-at={retryAfter.retry?.receivedAt ?? ''}>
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
        <PaperOpenForm ownerId={ownerId} onClose={closeForm} confirmSession={confirmSession} onRecorded={() => { void fetchTrades(0); }} />
      </div>
      {(error || actionError) && <div role="alert" className="flex items-start gap-3 p-4 rounded-xl border border-amber-500/30 bg-amber-500/5 text-sm text-amber-100">
        <AlertCircle className="size-5 shrink-0" /><div>{error || actionError}
          {sessionExpired && <Link prefetch={false} href="/login" className="block underline mt-2">Se reconnecter</Link>}
        </div>
      </div>}
      {uncertainIds.map(id => <Button key={id} variant="secondary" disabled={closingId !== null || retryAfter.waiting}
        data-testid={'paper-reconcile-' + id} onClick={() => void handleClosePosition(id, true)}>Vérifier cette clôture</Button>)}
      {retryAfter.waiting && <p role="status" className="text-sm text-amber-200">Limite temporaire. Patiente avant de vérifier manuellement. Aucune relance automatique.</p>}
      {stale && <p role="status" className="text-sm text-amber-200">Données potentiellement périmées. Actualise avant de clôturer une position.</p>}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4" aria-busy={loading}>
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
          <div className={`mt-2 text-base sm:text-xl font-bold flex flex-wrap items-baseline gap-x-1 ${stats && stats.totalPnl < 0 ? 'text-red-400' : 'text-white'}`} data-testid="paper-stat-pnl">
            {stats ? <><span className="whitespace-nowrap tabular-nums">{formatPaperNumber(stats.totalPnl, true)}</span>{' '}<span>USDT</span></> : '—'}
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
