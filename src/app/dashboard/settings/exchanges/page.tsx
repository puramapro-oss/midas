'use client';

import { FormEvent, useCallback, useEffect, useState } from 'react';
import { ArrowLeft, KeyRound, RefreshCw, ShieldCheck, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { VantageStatusPanel } from '@/components/brokers/VantageStatusPanel';
import { LegalConsentPanel } from '@/components/brokers/LegalConsentPanel';
import { PersonalBrokerStatusPanel } from '@/components/brokers/PersonalBrokerStatusPanel';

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

type Authorization = {
  id: string;
  provider: 'kraken' | 'metaapi';
  broker_connection_id: string | null;
  credential_source: 'system' | 'user';
  status: 'pending' | 'approved' | 'revoked';
  consent_version: string;
  consented_at: string;
  approved_at: string | null;
};

type AuthorizationState = {
  authorizations: Authorization[];
  liveTradingEnabled: boolean;
  personalAccount: boolean;
  consentVersionConfigured: boolean;
};

export default function ExchangesSettingsPage() {
  const router = useRouter();
  const [label, setLabel] = useState('Kraken lecture seule');
  const [identifier, setIdentifier] = useState('');
  const [secret, setSecret] = useState('');
  const [connections, setConnections] = useState<Connection[]>([]);
  const [authorizations, setAuthorizations] = useState<Authorization[]>([]);
  const [liveTradingEnabled, setLiveTradingEnabled] = useState(false);
  const [personalAccount, setPersonalAccount] = useState(false);
  const [consentVersionConfigured, setConsentVersionConfigured] = useState(false);
  const [authorizationState, setAuthorizationState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [connectionsError, setConnectionsError] = useState<string | null>(null);
  const [requestLive, setRequestLive] = useState(false);
  const [consentChecked, setConsentChecked] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    setAuthorizationState('loading');
    setConsentChecked(false);
    await Promise.all([
      (async () => {
        try {
          const response = await fetch('/api/live/authorizations', { cache: 'no-store', signal: AbortSignal.timeout(15000) });
          const body = await response.json() as Partial<AuthorizationState>;
          if (!response.ok || !Array.isArray(body.authorizations) || typeof body.personalAccount !== 'boolean' ||
              typeof body.consentVersionConfigured !== 'boolean' || typeof body.liveTradingEnabled !== 'boolean') {
            throw new Error('Authorization state unavailable');
          }
          setAuthorizations(body.authorizations);
          setLiveTradingEnabled(body.liveTradingEnabled);
          setPersonalAccount(body.personalAccount);
          setConsentVersionConfigured(body.consentVersionConfigured);
          setAuthorizationState('ready');
        } catch {
          setAuthorizations([]);
          setPersonalAccount(false);
          setConsentVersionConfigured(false);
          setAuthorizationState('error');
        }
      })(),
      (async () => {
        try {
          const response = await fetch('/api/broker-connections', { cache: 'no-store', signal: AbortSignal.timeout(15000) });
          const body = await response.json();
          if (!response.ok || !Array.isArray(body.connections)) throw new Error('Connections unavailable');
          setConnections(body.connections);
          setConnectionsError(null);
        } catch {
          setConnections([]);
          setConnectionsError('Connexions supplémentaires indisponibles. Les identifiants personnels restent dans le coffre.');
        }
      })(),
    ]);
  }, []);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      refresh().catch(() => {
        if (active) setStatus('État des connexions inconnu. Réessaie sans ressaisir de secret.');
      });
    });
    return () => { active = false; };
  }, [refresh]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setStatus('Validation en lecture seule en cours…');
    const payload = { provider: 'kraken' as const, environment: 'mainnet_readonly', label, apiKey: identifier, secret, requestLive };
    try {
      const response = await fetch('/api/broker-connections', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error ?? 'Connexion non vérifiée');
      setIdentifier('');
      setSecret('');
      setRequestLive(false);
      setStatus(requestLive ? 'Connexion Kraken vérifiée pour lecture et trading, en attente de consentement et d’approbation.' :
        'Connexion vérifiée et chiffrée. Aucun ordre fournisseur n’est activé.');
      await refresh();
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'État de connexion inconnu');
    } finally {
      setBusy(false);
    }
  }

  async function requestAuthorization(credentialSource: 'system' | 'user', connectionId: string | null) {
    if (busy || authorizationState !== 'ready' || !consentVersionConfigured || (credentialSource === 'system' && !personalAccount)) return;
    if (!consentChecked) { setStatus('Coche le consentement explicite avant de continuer.'); return; }
    setBusy(true);
    setStatus('Enregistrement du consentement…');
    try {
      const response = await fetch('/api/live/authorizations', { method: 'POST', signal: AbortSignal.timeout(15000), headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider: 'kraken', credentialSource, connectionId, consent: true,
          confirmation: 'J’autorise MIDAS à exécuter des ordres réels dans mes plafonds.' }) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error ?? 'Consentement non enregistré');
      if (response.status !== 202 || body.status !== 'pending') throw new Error('Réponse non confirmée. Actualise le statut avant de réessayer.');
      setConsentChecked(false);
      setStatus('Consentement enregistré. L’exécution reste bloquée : approbation serveur, vérifications fournisseur et protections financières restent obligatoires.');
      await refresh();
    } catch (error) {
      setStatus(error instanceof Error && !['TimeoutError', 'AbortError'].includes(error.name) ? error.message :
        'Réponse non confirmée. Actualise le statut avant de réessayer.');
    } finally {
      setBusy(false);
    }
  }

  async function revokeMetaApiConsent() {
    setBusy(true);
    setStatus('Révocation du consentement MetaApi…');
    try {
      const response = await fetch('/api/live/authorizations', {
        method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ provider: 'metaapi' }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || body.revoked !== true) throw new Error(body.error ?? 'Révocation non confirmée');
      setStatus('Consentement MetaApi révoqué dans MIDAS. Aucun nouvel enregistrement n’est proposé.');
      await refresh();
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'État de révocation inconnu');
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

  const metaAuthorization = authorizations.find(candidate => candidate.provider === 'metaapi' && candidate.status !== 'revoked')
    ?? authorizations.find(candidate => candidate.provider === 'metaapi');
  const fieldClass = 'min-h-11 w-full rounded-xl border border-white/10 bg-black/30 px-3 text-sm text-white outline-none focus:border-[#FFD700]/70';
  const consentDisabled = busy || authorizationState !== 'ready' || !consentChecked || !consentVersionConfigured;
  const consentHelp = busy ? 'Une opération est en cours. Attends sa confirmation.' :
    !consentVersionConfigured ? 'La version du consentement live doit être configurée côté serveur.' :
    !consentChecked ? `Coche le consentement ci-dessus pour rendre les boutons disponibles.${personalAccount ? ' Les champs API peuvent rester vides pour ton compte personnel.' : ''}` :
    'Choisis le fournisseur pour enregistrer ta demande. Aucun ordre ne sera envoyé.';
  const consentControl = <div className="space-y-2 rounded-xl border border-amber-300/20 bg-amber-300/[0.04] p-4">
    <label className="flex cursor-pointer items-start gap-3 text-sm text-white/80">
      <input type="checkbox" checked={consentChecked} disabled={busy || authorizationState !== 'ready'}
        aria-describedby="financial-consent-help" onChange={event => setConsentChecked(event.target.checked)} className="mt-1 size-4 shrink-0" />
      <span>J’autorise MIDAS à exécuter des ordres réels dans mes plafonds. Cette demande reste révocable et ne désactive aucune protection.
        Cocher cette case ne l’enregistre pas. Clique ensuite sur le bouton du fournisseur. La case est remise à zéro après chaque enregistrement.</span>
    </label>
    <p id="financial-consent-help" role="status" className="text-sm text-amber-100/80">{consentHelp}</p>
  </div>;

  return (
    <div className="space-y-6" data-testid="exchanges-page">
      <div className="flex items-center gap-4">
        <button type="button" onClick={() => router.push('/dashboard/settings')} aria-label="Retour aux paramètres"
          className="flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-white/70 hover:text-white">
          <ArrowLeft className="h-4 w-4" />
        </button>
        <div>
          <h1 className="font-[family-name:var(--font-orbitron)] text-2xl font-bold text-white">Connexions courtier</h1>
          <p className="mt-1 text-sm text-white/50">Connexions, consentement et protections de l’exécution réelle</p>
        </div>
      </div>

      <div className="rounded-2xl border border-[#FFD700]/25 bg-[#FFD700]/[0.04] p-4 text-sm text-white/70" role="note">
        <div className="flex items-start gap-3"><ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#FFD700]" />
          <p><strong className="text-white">Protections obligatoires.</strong> Les identifiants sont isolés par compte. Un consentement enregistré
            ne déclenche aucun ordre : plafonds, D2A, NIYAMA, arrêt d’urgence et approbation serveur restent exigés.
            État global : <strong className={liveTradingEnabled ? 'text-amber-200' : 'text-emerald-300'}>{authorizationState !== 'ready'
              ? 'vérification indisponible ou en cours' : liveTradingEnabled ? 'moteur armé' : 'moteur désactivé'}</strong>.
            Capital.com reste le courtier retenu en lecture seule, avec les identifiants déjà enregistrés. Cette page ne demande pas de nouvelle clé.
            MetaApi n’est plus proposé pour une connexion ou un consentement.</p>
        </div>
      </div>

      <section className="space-y-3 rounded-2xl border border-white/10 bg-white/[0.03] p-5" aria-labelledby="personal-live-title">
        <h2 id="personal-live-title" className="text-lg font-semibold text-white">MIDAS personnel</h2>
        <p className="text-sm text-white/60">{authorizationState === 'loading' ? 'Vérification du compte et du consentement…' :
          authorizationState === 'error' ? 'Impossible de vérifier le compte et la version du consentement. Réessaie sans ressaisir de secret.' : personalAccount
          ? 'Ce compte est le seul autorisé à demander l’usage des identifiants système de production.'
          : 'Ce compte n’est pas associé aux identifiants personnels de production. Aucun identifiant système ne lui est accessible.'}</p>
        {authorizationState === 'error' || (authorizationState === 'ready' && !consentVersionConfigured) ?
          <button type="button" disabled={busy} onClick={() => void refresh()}
            className="min-h-11 rounded-xl border border-white/20 px-4 text-sm text-white/80 disabled:opacity-40">Réessayer la vérification</button> : null}
        {personalAccount && authorizationState === 'ready' ? <PersonalBrokerStatusPanel /> : null}
        {personalAccount && authorizationState === 'ready' ? consentControl : null}
        {personalAccount && authorizationState === 'ready' ? <div className="flex flex-wrap gap-3">
          <button type="button" disabled={consentDisabled} aria-describedby="financial-consent-help"
            onClick={() => requestAuthorization('system', null)}
            className="min-h-11 rounded-xl border border-[#FFD700]/30 px-4 text-sm text-[#FFD700] disabled:opacity-40">
            Enregistrer mon consentement Kraken · {authorizations.find(candidate => candidate.provider === 'kraken' && candidate.credential_source === 'system')?.status ?? 'consentement requis'}
          </button>
          {metaAuthorization?.status === 'revoked' ? <p className="min-h-11 text-sm text-white/60">Consentement MetaApi · révoqué</p> : null}
          {metaAuthorization && metaAuthorization.status !== 'revoked' ? <button type="button" disabled={busy} onClick={() => revokeMetaApiConsent()}
            className="min-h-11 rounded-xl border border-red-400/30 px-4 text-sm text-red-200 disabled:opacity-40">
            Révoquer le consentement MetaApi · {metaAuthorization.status}
          </button> : null}
        </div> : null}
        {personalAccount && status ? <p role="status" aria-live="polite" className="text-sm text-white/80">{status}</p> : null}
      </section>

      <LegalConsentPanel />
      <VantageStatusPanel />

      <form onSubmit={submit} className="space-y-5 rounded-2xl border border-white/10 bg-white/[0.03] p-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="space-y-2 text-sm text-white/70">Fournisseur
            <input className={fieldClass} value="Kraken" readOnly />
          </label>
          <label className="space-y-2 text-sm text-white/70">Vérification
              <input className={fieldClass} value="Compte principal — aucun ordre envoyé" readOnly />
          </label>
          <label className="space-y-2 text-sm text-white/70">Nom local
            <input className={fieldClass} value={label} maxLength={50} required onChange={(event) => setLabel(event.target.value)} />
          </label>
          <label className="space-y-2 text-sm text-white/70">Clé API
            <input className={fieldClass} value={identifier} autoComplete="off" required onChange={(event) => setIdentifier(event.target.value)} />
          </label>
          <label className="space-y-2 text-sm text-white/70">Secret API
            <input className={fieldClass} type="password" value={secret} autoComplete="new-password" required onChange={(event) => setSecret(event.target.value)} />
          </label>
        </div>
        <label className="flex items-start gap-3 text-sm text-white/70">
          <input type="checkbox" checked={requestLive} onChange={event => setRequestLive(event.target.checked)} className="mt-1 size-4" />
          <span>Vérifier aussi les droits de trading Kraken, l’absence de retraits et la restriction IP. Cette vérification n’envoie aucun ordre.</span>
        </label>
        <p className="text-xs text-white/50">Les identifiants sont validés en lecture seule, chiffrés côté serveur puis effacés du formulaire. Ils ne sont jamais renvoyés par l’API.</p>
        <button disabled={busy} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#FFD700] px-4 font-semibold text-black disabled:opacity-50">
          {busy ? <RefreshCw className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />} Vérifier et enregistrer
        </button>
      </form>

      {!personalAccount && status ? <p role="status" aria-live="polite" className="rounded-xl border border-white/10 bg-black/30 p-3 text-sm text-white/70">{status}</p> : null}
      {!personalAccount && authorizationState === 'ready' ? consentControl : null}

      <section aria-labelledby="connections-title" className="space-y-3">
        <h2 id="connections-title" className="text-lg font-semibold text-white">Connexions supplémentaires enregistrées</h2>
        {connectionsError ? <p role="alert" className="text-sm text-amber-200">{connectionsError}</p> : connections.length === 0 ? <p className="text-sm text-white/50">{personalAccount
          ? 'Aucune connexion supplémentaire. Tes identifiants personnels restent dans le coffre de production ; vérifie-les dans MIDAS personnel.'
          : 'Aucune connexion supplémentaire validée pour ce compte.'}</p> : connections.map((connection) => (
          <article key={connection.id} className="flex flex-col gap-3 rounded-xl border border-white/10 bg-white/[0.03] p-4 sm:flex-row sm:items-center sm:justify-between">
            <div><p className="font-medium text-white">{connection.label}</p>
              <p className="text-xs text-white/50">{connection.provider} · {connection.environment}{connection.platform ? ` · ${connection.platform}` : ''} ·
                {connection.validation_state === 'verified_live' ? ' lecture + trading vérifiés' : ' lecture seule'}</p>
              <p className="mt-1 text-xs text-white/40">Vérifiée {new Date(connection.last_validated_at).toLocaleString('fr-FR')}</p></div>
            <div className="flex flex-wrap gap-2">
              {connection.provider === 'kraken' && connection.validation_state === 'verified_live' ? <button type="button"
                disabled={consentDisabled} aria-describedby="financial-consent-help"
                onClick={() => requestAuthorization('user', connection.id)}
                className="min-h-11 rounded-xl border border-[#FFD700]/30 px-3 text-sm text-[#FFD700] disabled:opacity-40">
                Demander l’autorisation live
              </button> : null}
              <button type="button" disabled={busy} onClick={() => revoke(connection.id)}
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-red-400/30 px-3 text-sm text-red-300 disabled:opacity-50">
                <Trash2 className="h-4 w-4" /> Révoquer dans MIDAS
              </button>
            </div>
          </article>
        ))}
      </section>
    </div>
  );
}
