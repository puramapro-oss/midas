'use client';

import { useState } from 'react';

const labels = { kraken: 'Kraken', metaapi: 'MetaApi / Vantage', capital: 'Capital.com' };
type Probe = { provider: keyof typeof labels; status: string; permissions?: { trading: string } };

function describeProbe(probe: Probe) {
  if (probe.provider === 'metaapi') return 'retiré du parcours opérationnel.';
  if (probe.status === 'not_configured') return 'lecture indisponible, configuration serveur incomplète.';
  if (probe.status !== 'up') return 'lecture non confirmée.';
  if (probe.provider === 'capital') return 'lecture authentifiée confirmée. Droits de trading non confirmés.';
  return probe.permissions?.trading === 'enabled'
    ? 'lecture authentifiée confirmée. Droits de trading déclarés par le fournisseur.'
    : 'lecture authentifiée confirmée. Droits de trading non confirmés.';
}

export function PersonalBrokerStatusPanel() {
  const [probes, setProbes] = useState<Probe[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function verify() {
    setBusy(true); setError(null); setProbes([]);
    try {
      const response = await fetch('/api/broker-connections/personal', {
        cache: 'no-store', headers: { 'X-Midas-Verify': 'personal' },
      });
      const body = await response.json();
      if (!response.ok || body.ordersEnabled !== false || !Array.isArray(body.providers)
        || body.providers.length !== Object.keys(labels).length
        || !Object.keys(labels).every(name => body.providers.some((probe: Probe) => probe?.provider === name))) {
        throw new Error('Invalid personal status');
      }
      setProbes(body.providers);
    } catch { setError('Lecture non confirmée. Vérifie le compte connecté puis réessaie.'); }
    finally { setBusy(false); }
  }
  return <div className="space-y-3 rounded-xl border border-emerald-400/20 p-4 text-sm text-[var(--text-primary)]">
    <p>Vérifie Kraken et Capital.com en lecture seule. Aucune clé à saisir. Aucun ordre activé.</p>
    <button type="button" disabled={busy} onClick={verify}
      className="min-h-11 max-w-full rounded-xl border border-emerald-400/60 px-4 py-2 focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-70">
      {busy ? 'Lecture en cours…' : 'Vérifier mes connexions personnelles'}
    </button>
    {error ? <p role="alert">{error}</p> : null}
    <div role="status" aria-busy={busy} className="space-y-2">{probes.map(probe => <p key={probe.provider}>
      <strong>{labels[probe.provider]}</strong> : {describeProbe(probe)}
    </p>)}</div>
  </div>;
}
