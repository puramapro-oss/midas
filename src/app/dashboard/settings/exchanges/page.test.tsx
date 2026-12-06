import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ExchangesSettingsPage from './page';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/components/brokers/LegalConsentPanel', () => ({ LegalConsentPanel: () => <div>Documents</div> }));
vi.mock('@/components/brokers/VantageStatusPanel', () => ({ VantageStatusPanel: () => <div>Vantage</div> }));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let root: ReturnType<typeof createRoot>;
let container: HTMLDivElement;
afterEach(async () => { if (root) await act(async () => root.unmount()); container?.remove(); vi.unstubAllGlobals(); });
async function mount(personal: boolean) {
  let requested = false;
  const network = vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === 'POST') { requested = true; return Response.json({ status: 'pending' }, { status: 202 }); }
    return Response.json(url === '/api/broker-connections' ? { connections: [] } : {
      personalAccount: personal, liveTradingEnabled: false, consentVersionConfigured: true,
      authorizations: requested ? [{ provider: 'kraken', credential_source: 'system', status: 'pending' }] : [],
    });
  });
  vi.stubGlobal('fetch', network); container = document.createElement('div'); document.body.append(container);
  root = createRoot(container); await act(async () => root.render(<ExchangesSettingsPage />));
  return network;
}
describe('personal ownership and explicit consent', () => {
  it('does not offer system credentials to a different connected account', async () => {
    await mount(false);
    expect(container.textContent).toContain('Ce compte n’est pas associé');
    expect(container.textContent).not.toContain('Vérifier mes connexions personnelles');
    expect(container.textContent).not.toContain('Enregistrer mon consentement Kraken');
  });
  it('checkbox alone does not record consent; the named provider button records a pending request', async () => {
    const network = await mount(true);
    expect(container.textContent).toContain('Tes identifiants personnels restent dans le coffre');
    const button = [...container.querySelectorAll('button')].find(b => b.textContent?.includes('Enregistrer mon consentement Kraken'))!;
    const checkbox = [...container.querySelectorAll('input[type=checkbox]')].find(i => i.closest('label')?.textContent?.includes('J’autorise MIDAS'))!;
    expect(button.disabled).toBe(true);
    await act(async () => (checkbox as HTMLInputElement).click());
    expect(network.mock.calls.filter(([, options]) => options?.method === 'POST')).toHaveLength(0);
    await act(async () => button.click());
    const writes = network.mock.calls.filter(([, options]) => options?.method === 'POST');
    expect(writes).toHaveLength(1);
    expect(JSON.parse(writes[0][1]?.body as string)).toEqual({ provider: 'kraken', credentialSource: 'system',
      connectionId: null, consent: true, confirmation: 'J’autorise MIDAS à exécuter des ordres réels dans mes plafonds.' });
    expect(container.textContent).toContain('Kraken · pending');
    expect(container.textContent).toContain('moteur désactivé');
  });
});
