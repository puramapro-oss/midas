'use client';

import { FormEvent, useCallback, useEffect, useState } from 'react';
import { ArrowLeft, KeyRound, RefreshCw, ShieldCheck, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { VantageStatusPanel } from '@/components/brokers/VantageStatusPanel';

type Connection = {
  id: string;
  provider: 'binance' | 'kraken' | 'metaapi';
  environment: 'testnet' | 'mainnet_readonly' | 'demo';
  platform: 'mt4' | 'mt5' | null;
  label: string;
  validation_state: string;
  permissions: string[];
  last_validated_at: string;
};

export default function ExchangesSettingsPage() {
  const router = useRouter();
  const [provider, setProvider] = useState<'kraken' | 'metaapi'>('kraken');
  const [label, setLabel] = useState('Kraken lecture seule');
  const [identifier, setIdentifier] = useState('');
  const [secret, setSecret] = useState('');
  const [platform, setPlatform] = useState<'mt4' | 'mt5'>('mt4');
  const [region, setRegion] = useState('london');
  const [connections, setConnections] = useState<Connection[]>([]);
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    const response = await fetch('/api/broker-connections', { cache: 'no-store' });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error ?? 'Connexions indisponibles');
    setConnections(body.connections ?? []);
  }, []);

  useEffect(() => {
    let active = true;
    fetch('/api/broker-connections', { cache: 'no-store' })
      .then(async (response) => {
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body.error ?? 'Connexions indisponibles');
        if (active) setConnections(body.connections ?? []);
      })
      .catch(() => {
        if (active) setStatus('État des connexions inconnu. Réessaie sans ressaisir de secret.');
      });
    return () => { active = false; };
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setStatus('Validation en lecture seule en cours…');
    const payload = provider === 'kraken'
      ? { provider, environment: 'mainnet_readonly', label, apiKey: identifier, secret }
      : { provider, environment: 'mainnet_readonly', label, platform, region, accountId: identifier, token: secret };
    try {
      const response = await fetch('/api/broker-connections', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error ?? 'Connexion non vérifiée');
      setIdentifier('');
      setSecret('');
      setStatus('Connexion vérifiée et chiffrée. Aucun ordre fournisseur n’est activé.');
      await refresh();
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'État de connexion inconnu');
    } finally {
      setBusy(false);
    }
  }

  async function revoke(id: string) {
    setBusy(true);
    setStatus('Révocation locale en cours…');
    try {
      const response = await fetch('/api/broker-connections', {
        method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error ?? 'Révocation non confirmée');
      setStatus(body.message);
      await refresh();
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'État de révocation inconnu');
    } finally {
      setBusy(false);
    }
  }

  const fieldClass = 'min-h-11 w-full rounded-xl border border-white/10 bg-black/30 px-3 text-sm text-white outline-none focus:border-[#FFD700]/70';

  return (
    <div className="space-y-6" data-testid="exchanges-page">
      <div className="flex items-center gap-4">
        <button type="button" onClick={() => router.push('/dashboard/settings')} aria-label="Retour aux paramètres"
          className="flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-white/70 hover:text-white">
          <ArrowLeft className="h-4 w-4" />
        </button>
        <div>
          <h1 className="font-[family-name:var(--font-orbitron)] text-2xl font-bold text-white">Connexions courtier</h1>
          <p className="mt-1 text-sm text-white/50">Validation de compte et données uniquement — exécution réelle désactivée</p>
        </div>
      </div>

      <div className="rounded-2xl border border-[#FFD700]/25 bg-[#FFD700]/[0.04] p-4 text-sm text-white/70" role="note">
        <div className="flex items-start gap-3"><ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#FFD700]" />
          <p><strong className="text-white">NIYAMA actif.</strong> MIDAS vérifie l’accès en lecture et chiffre les identifiants par compte.
            Les ordres restent simulés. Binance est désactivé ; utilise une clé Kraken sans retrait ou un compte MetaApi autorisé.</p>
        </div>
      </div>

      <VantageStatusPanel />

      <form onSubmit={submit} className="space-y-5 rounded-2xl border border-white/10 bg-white/[0.03] p-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="space-y-2 text-sm text-white/70">Fournisseur
            <select className={fieldClass} value={provider} onChange={(event) => {
              const next = event.target.value as 'kraken' | 'metaapi';
              setProvider(next); setLabel(next === 'kraken' ? 'Kraken lecture seule' : 'MetaApi lecture seule');
              setIdentifier(''); setSecret('');
            }}><option value="kraken">Kraken</option><option value="metaapi">MetaApi / MT4-MT5</option></select>
          </label>
          <label className="space-y-2 text-sm text-white/70">Environnement
              <input className={fieldClass} value="Compte principal — lecture seule" readOnly />
          </label>
          <label className="space-y-2 text-sm text-white/70">Nom local
            <input className={fieldClass} value={label} maxLength={50} required onChange={(event) => setLabel(event.target.value)} />
          </label>
          <label className="space-y-2 text-sm text-white/70">{provider === 'kraken' ? 'Clé API' : 'Identifiant du compte MetaApi'}
            <input className={fieldClass} value={identifier} autoComplete="off" required onChange={(event) => setIdentifier(event.target.value)} />
          </label>
          <label className="space-y-2 text-sm text-white/70">{provider === 'kraken' ? 'Secret API' : 'Jeton MetaApi'}
            <input className={fieldClass} type="password" value={secret} autoComplete="new-password" required onChange={(event) => setSecret(event.target.value)} />
          </label>
          {provider === 'metaapi' && <>
            <label className="space-y-2 text-sm text-white/70">Plateforme
              <select className={fieldClass} value={platform} onChange={(event) => setPlatform(event.target.value as 'mt4' | 'mt5')}>
                <option value="mt4">MT4</option><option value="mt5">MT5</option>
              </select>
            </label>
            <label className="space-y-2 text-sm text-white/70">Région MetaApi
              <input className={fieldClass} value={region} pattern="[a-z0-9-]{2,32}" required onChange={(event) => setRegion(event.target.value)} />
            </label>
          </>}
        </div>
        <p className="text-xs text-white/50">Les identifiants sont validés en lecture seule, chiffrés côté serveur puis effacés du formulaire. Ils ne sont jamais renvoyés par l’API.</p>
        <button disabled={busy} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#FFD700] px-4 font-semibold text-black disabled:opacity-50">
          {busy ? <RefreshCw className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />} Vérifier et enregistrer
        </button>
      </form>

      {status && <p role="status" aria-live="polite" className="rounded-xl border border-white/10 bg-black/30 p-3 text-sm text-white/70">{status}</p>}

      <section aria-labelledby="connections-title" className="space-y-3">
        <h2 id="connections-title" className="text-lg font-semibold text-white">Connexions enregistrées</h2>
        {connections.length === 0 ? <p className="text-sm text-white/50">Aucune connexion validée pour ce compte.</p> : connections.map((connection) => (
          <article key={connection.id} className="flex flex-col gap-3 rounded-xl border border-white/10 bg-white/[0.03] p-4 sm:flex-row sm:items-center sm:justify-between">
            <div><p className="font-medium text-white">{connection.label}</p>
              <p className="text-xs text-white/50">{connection.provider} · {connection.environment}{connection.platform ? ` · ${connection.platform}` : ''} · lecture seule</p>
              <p className="mt-1 text-xs text-white/40">Vérifiée {new Date(connection.last_validated_at).toLocaleString('fr-FR')}</p></div>
            <button type="button" disabled={busy} onClick={() => revoke(connection.id)}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-red-400/30 px-3 text-sm text-red-300 disabled:opacity-50">
              <Trash2 className="h-4 w-4" /> Révoquer dans MIDAS
            </button>
          </article>
        ))}
      </section>
    </div>
  );
}
