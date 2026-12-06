import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ExchangesSettingsPage from './page';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/components/brokers/LegalConsentPanel', () => ({ LegalConsentPanel: () => <div>Documents</div> }));
vi.mock('@/components/brokers/VantageStatusPanel', () => ({ VantageStatusPanel: () => <div>Vantage</div> }));
vi.mock('@/components/brokers/PersonalBrokerStatusPanel', () => ({ PersonalBrokerStatusPanel: () => <div>Connexions personnelles</div> }));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let root: ReturnType<typeof createRoot>;
let container: HTMLDivElement;
afterEach(async () => { if (root) await act(async () => root.unmount()); container?.remove(); vi.unstubAllGlobals(); });
type Options = { personal?: boolean; version?: boolean; authError?: boolean; connectionsError?: boolean; postError?: boolean };
async function mountConsent(options: Options = {}) {
  const requests: string[] = [];
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === 'POST') {
      if (options.postError) return Response.json({ error: 'Demande non enregistrée' }, { status: 422 });
      const body = JSON.parse(init.body as string); requests.push(body.provider);
      return Response.json({ status: 'pending', liveTradingEnabled: false }, { status: 202 });
    }
    if (url === '/api/broker-connections') return Response.json({ connections: [] }, { status: options.connectionsError ? 503 : 200 });
    return Response.json({ personalAccount: options.personal !== false, consentVersionConfigured: options.version !== false,
      liveTradingEnabled: false, authorizations: requests.map(provider => ({ provider, credential_source: 'system', status: 'pending' })) },
    { status: options.authError ? 503 : 200 });
  });
  vi.stubGlobal('fetch', fetcher); container = document.createElement('div'); document.body.append(container);
  root = createRoot(container); await act(async () => root.render(<ExchangesSettingsPage />));
  return fetcher;
}
const personalSection = () => container.querySelector<HTMLElement>('[aria-labelledby="personal-live-title"]')!;
const consentBox = () => [...container.querySelectorAll<HTMLInputElement>('input[type=checkbox]')]
  .find(input => input.closest('label')?.textContent?.includes('J’autorise MIDAS'))!;
const button = (name: string) => [...container.querySelectorAll<HTMLButtonElement>('button')].find(b => b.textContent?.includes(name))!;
const writes = (fetcher: Awaited<ReturnType<typeof mountConsent>>) => fetcher.mock.calls.filter(([, init]) => init?.method === 'POST');

describe('visible voluntary personal consent', () => {
  it('keeps the unchecked financial confirmation next to the provider buttons and explains why they are disabled', async () => {
    await mountConsent();
    expect(personalSection().contains(consentBox())).toBe(true);
    expect(consentBox().checked).toBe(false);
    expect(personalSection().textContent).toContain('Coche le consentement');
    expect(button('Enregistrer mon consentement Kraken').disabled).toBe(true);
  });
  it('records each provider only after explicit confirmation, with empty API fields and no secret submission', async () => {
    const fetcher = await mountConsent();
    for (const provider of ['Kraken', 'MetaApi']) {
      await act(async () => consentBox().click());
      expect(button(`Enregistrer mon consentement ${provider}`).disabled).toBe(false);
      await act(async () => button(`Enregistrer mon consentement ${provider}`).click());
      expect(consentBox().checked).toBe(false);
      expect(button(`Enregistrer mon consentement ${provider}`).disabled).toBe(true);
      expect(personalSection().textContent).toContain(`${provider} · pending`);
    }
    expect(writes(fetcher)).toHaveLength(2);
    for (const [url, init] of writes(fetcher)) {
      expect(url).toBe('/api/live/authorizations');
      expect(Object.keys(JSON.parse(init!.body as string)).sort()).toEqual(['confirmation', 'connectionId', 'consent', 'credentialSource', 'provider']);
      expect(JSON.parse(init!.body as string).credentialSource).toBe('system');
    }
    expect(container.querySelector<HTMLInputElement>('input[type=password]')!.value).toBe('');
    expect(container.textContent).toContain('moteur désactivé');
  });
  it('a failed supplemental connection list does not erase the verified personal authorization state', async () => {
    const fetcher = await mountConsent({ connectionsError: true });
    expect(personalSection().textContent).toContain('Ce compte est le seul autorisé');
    expect(container.textContent).toContain('Connexions supplémentaires indisponibles');
    await act(async () => consentBox().click());
    expect(button('Enregistrer mon consentement Kraken').disabled).toBe(false);
    expect(writes(fetcher)).toHaveLength(0);
  });
  it('an authorization API failure stays closed and can be retried without entering secrets', async () => {
    const options = { authError: true }; const fetcher = await mountConsent(options);
    expect(personalSection().textContent).toContain('Impossible de vérifier');
    expect(button('Enregistrer mon consentement Kraken')).toBeUndefined();
    options.authError = false;
    await act(async () => button('Réessayer la vérification').click());
    expect(button('Enregistrer mon consentement Kraken').disabled).toBe(true);
    expect(writes(fetcher)).toHaveLength(0);
  });
  it('missing consent version remains a visible legitimate block even when the checkbox is checked', async () => {
    const fetcher = await mountConsent({ version: false });
    expect(personalSection().textContent).toContain('version du consentement');
    await act(async () => consentBox().click());
    expect(button('Enregistrer mon consentement Kraken').disabled).toBe(true);
    expect(writes(fetcher)).toHaveLength(0);
  });
  it('a rejected POST never claims the consent was recorded and releases the busy state', async () => {
    await mountConsent({ postError: true });
    await act(async () => consentBox().click());
    await act(async () => button('Enregistrer mon consentement MetaApi').click());
    expect(personalSection().textContent).toContain('Demande non enregistrée');
    expect(container.textContent).not.toContain('Consentement enregistré.');
    expect(button('Enregistrer mon consentement MetaApi').disabled).toBe(false);
  });
});
