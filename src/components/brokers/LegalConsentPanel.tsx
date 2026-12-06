'use client';

import { useEffect, useState } from 'react';

const documents = {
  cgu: { label: 'Conditions générales d’utilisation', href: '/legal/cgu' },
  cgv: { label: 'Conditions générales de vente', href: '/legal/cgv' },
  confidentialite: { label: 'Politique de confidentialité', href: '/legal/privacy' },
};
type Document = keyof typeof documents;

async function loadPendingDocuments(): Promise<Document[]> {
  const response = await fetch('/api/legal/accept', { cache: 'no-store' });
  const body = await response.json();
  if (!response.ok || !Array.isArray(body.pendingDocs) ||
      !body.pendingDocs.every((key: unknown) => typeof key === 'string' && Object.hasOwn(documents, key))) {
    throw new Error('Les acceptations légales sont indisponibles.');
  }
  return body.pendingDocs;
}

export function LegalConsentPanel() {
  const [pending, setPending] = useState<Document[] | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    void loadPendingDocuments().then(docs => { if (active) setPending(docs); })
      .catch(() => { if (active) setError('Impossible de vérifier les acceptations légales.'); });
    return () => { active = false; };
  }, []);

  async function accept() {
    if (!confirmed || !pending?.length || busy) return;
    setBusy(true); setError(null);
    try {
      for (const docType of pending) {
        const response = await fetch('/api/legal/accept', { method: 'POST',
          headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ docType }) });
        if (!response.ok || (await response.json()).ok !== true) throw new Error('Acceptation non confirmée. Réessaie.');
      }
      setPending(await loadPendingDocuments()); setConfirmed(false);
    } catch { setError('Acceptation non confirmée. Réessaie.'); }
    finally { setBusy(false); }
  }

  return <section aria-labelledby="legal-consent-title" className="space-y-3 rounded-2xl border border-white/10 bg-white/[0.03] p-5">
    <h2 id="legal-consent-title" className="text-lg font-semibold text-white">Documents et acceptations</h2>
    {pending?.length === 0 ? <p role="status" className="text-sm text-emerald-300">Acceptations légales enregistrées. Le trading reste soumis à son consentement et aux protections.</p> : <>
      <p className="text-sm text-white/60">Lis les documents avant de confirmer leur acceptation. Cette action ne donne aucune autorisation d’ordre.</p>
      <ul className="space-y-2 text-sm text-[#FFD700]">{(pending ?? Object.keys(documents) as Document[]).map(doc =>
        <li key={doc}><a href={documents[doc].href} target="_blank" rel="noopener noreferrer" className="underline">{documents[doc].label}</a></li>)}</ul>
      <label className="flex items-start gap-3 text-sm text-white/70">
        <input type="checkbox" checked={confirmed} disabled={busy || pending === null}
          onChange={event => setConfirmed(event.target.checked)} className="mt-1 size-4" />
        <span>J’ai lu et j’accepte les documents indiqués.</span>
      </label>
      <button type="button" onClick={() => void accept()} disabled={!confirmed || busy || !pending?.length}
        className="min-h-11 rounded-xl border border-[#FFD700]/30 px-4 text-sm text-[#FFD700] disabled:opacity-40">
        {busy ? 'Enregistrement…' : 'Enregistrer mes acceptations'}
      </button>
    </>}
    {error ? <p role="alert" className="text-sm text-amber-200">{error}</p> : null}
  </section>;
}
