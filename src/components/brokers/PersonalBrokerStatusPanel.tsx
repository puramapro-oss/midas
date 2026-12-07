'use client';

import { useState } from 'react';

type Probe = { provider: 'kraken' | 'metaapi'; status: string; permissions: { trading: string }; observedAt: string };

export function PersonalBrokerStatusPanel() {
  const [probes, setProbes] = useState<Probe[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function verify() {
    setBusy(true); setError(null); setProbes([]);
    try {
      const response = await fetch('/api/broker-connections/personal', { cache: 'no-store' });
      const body = await response.json();
      if (!response.ok || !Array.isArray(body.providers)) throw new Error('Lecture non confirmée. Vérifie le compte connecté puis réessaie.');
      setProbes(body.providers);
    } catch { setError('Lecture non confirmée. Vérifie le compte connecté puis réessaie.'); }
    finally { setBusy(false); }
  }
  return <div className="space-y-3 rounded-xl border border-emerald-400/20 p-4">
    <p className="text-sm text-white/70">Les identifiants personnels sont déjà conservés dans le coffre de production. Aucune nouvelle clé à saisir.</p>
    <button type="button" disabled={busy} onClick={verify}
      className="min-h-11 rounded-xl border border-emerald-400/30 px-4 text-sm text-emerald-200 disabled:opacity-40">
      {busy ? 'Lecture en cours…' : 'Vérifier mes connexions personnelles'}
    </button>
    {error ? <p role="alert" className="text-sm text-amber-200">{error}</p> : null}
    <div aria-live="polite">{probes.map(probe => <p key={probe.provider} className="text-sm text-white/70">
      {probe.provider === 'kraken' ? 'Kraken' : 'MetaApi / Vantage'} : {probe.status === 'up' ? 'lecture authentifiée confirmée' : probe.status === 'disabled' ? 'retiré du parcours opérationnel' : 'lecture non confirmée'}.
      {probe.status === 'up' && probe.permissions.trading === 'enabled' ? ' Droits de trading déclarés par le fournisseur.' : ' Droits de trading non confirmés.'}
      {' Aucun ordre activé.'}
    </p>)}</div>
  </div>;
}
