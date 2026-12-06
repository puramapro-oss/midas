'use client';

import { useState } from 'react';
import { RefreshCw, ShieldCheck } from 'lucide-react';

type VantageSnapshot = {
  status: 'connected';
  account: { currency: string; balance: number; equity: number; margin: number; freeMargin: number };
  positions: unknown[];
  recentDeals: unknown[];
  quote: { symbol: string; bid: number; ask: number; timestamp: number };
  accountServer?: string;
  provisioningStatus?: 'verified' | 'scope_denied';
  provisioning: { name: string; server: string; platform: string; state: string; connectionStatus: string } | null;
  tradingPermission: 'enabled' | 'disabled';
  observedAt: string;
};

const money = (value: number, currency: string) =>
  new Intl.NumberFormat('fr-FR', { style: 'currency', currency }).format(value);

export function VantageStatusPanel() {
  const [snapshot, setSnapshot] = useState<VantageSnapshot | null>(null);
  const [state, setState] = useState<'idle' | 'loading' | 'forbidden' | 'unavailable'>('idle');

  async function refresh() {
    setSnapshot(null);
    setState('loading');
    const response = await fetch('/api/admin/vantage', { cache: 'no-store' }).catch(() => null);
    if (!response) { setState('unavailable'); return; }
    if (response.status === 403) { setState('forbidden'); return; }
    const body = await response.json().catch(() => null);
    if (!response.ok || body?.status !== 'connected') { setState('unavailable'); return; }
    setSnapshot(body as VantageSnapshot);
    setState('idle');
  }

  return (
    <section aria-labelledby="vantage-title" className="space-y-4 rounded-2xl border border-emerald-400/20 bg-emerald-400/[0.04] p-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 id="vantage-title" className="flex items-center gap-2 text-lg font-semibold text-white">
            <ShieldCheck className="h-5 w-5 text-emerald-300" /> Vantage MT4 via MetaApi
          </h2>
          <p className="mt-1 text-xs text-white/50">Lecture seule opérateur · aucun ordre fournisseur</p>
        </div>
        <button type="button" onClick={refresh} disabled={state === 'loading'}
          className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-emerald-300/30 px-3 text-sm text-emerald-200 disabled:opacity-50">
          <RefreshCw className={`h-4 w-4 ${state === 'loading' ? 'animate-spin' : ''}`} /> Actualiser
        </button>
      </div>

      {state === 'forbidden' && <p role="status" className="text-sm text-white/60">Réservé au titulaire personnel associé ou au super-administrateur.</p>}
      {state === 'unavailable' && <p role="alert" className="text-sm text-amber-200">État inconnu : la dernière lecture fournisseur n’a pas été confirmée.</p>}
      {!snapshot && state === 'idle' && <p className="text-sm text-white/60">Actualise pour effectuer les lectures GET autorisées.</p>}
      {snapshot && (
        <div className="space-y-3" aria-live="polite">
          {snapshot.provisioning ? <p className="text-sm text-emerald-200">Connecté · {snapshot.provisioning.name} · {snapshot.provisioning.server} · {snapshot.provisioning.platform.toUpperCase()}</p>
            : <p className="text-sm text-emerald-200">Lecture du compte confirmée · {snapshot.accountServer}</p>}
          {snapshot.provisioningStatus === 'scope_denied' ? <p className="text-xs text-amber-200">Accès au provisioning refusé par MetaApi ; l’identité est vérifiée directement par le compte authentifié.</p> : null}
          <p className={`text-xs ${snapshot.tradingPermission === 'enabled' ? 'text-emerald-200' : 'text-amber-200'}`}>
            Droits de trading fournisseur : {snapshot.tradingPermission === 'enabled' ? 'confirmés' : 'non confirmés'}
          </p>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Metric label="Solde" value={money(snapshot.account.balance, snapshot.account.currency)} />
            <Metric label="Équité" value={money(snapshot.account.equity, snapshot.account.currency)} />
            <Metric label="Marge utilisée" value={money(snapshot.account.margin, snapshot.account.currency)} />
            <Metric label="Marge disponible" value={money(snapshot.account.freeMargin, snapshot.account.currency)} />
          </div>
          <p className="text-xs text-white/50">Positions / deals 30 j : {snapshot.positions.length} / {snapshot.recentDeals.length}</p>
          <p className="text-xs text-white/50">EUR/USD {snapshot.quote.bid} / {snapshot.quote.ask} · observation {new Date(snapshot.observedAt).toLocaleString('fr-FR')}</p>
          <p className="text-xs text-white/50">Lecture fournisseur uniquement ; cette vérification n’active pas le trading réel.</p>
        </div>
      )}
    </section>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return <div className="rounded-xl border border-white/10 bg-black/20 p-3"><p className="text-xs text-white/45">{label}</p><p className="mt-1 font-medium text-white">{value}</p></div>;
}
