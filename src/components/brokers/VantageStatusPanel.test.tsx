// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VantageStatusPanel } from './VantageStatusPanel';

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function mount() {
  await act(async () => root.render(<VantageStatusPanel />));
}

async function refresh() {
  const button = container.querySelector('button');
  if (!button) throw new Error('Missing refresh button');
  await act(async () => button.click());
}

const confirmed = {
  status: 'connected',
  account: { currency: 'USD', balance: 1000, equity: 1010, margin: 10, freeMargin: 1000 },
  positions: [], recentDeals: [],
  quote: { symbol: 'EUR/USD', bid: 1.1, ask: 1.2, timestamp: Date.now() },
  provisioning: { name: 'MIDAS-Vantage-MT4-RO', server: 'VantageMarkets-Live 6',
    platform: 'mt4', state: 'DEPLOYED', connectionStatus: 'CONNECTED' },
  tradingPermission: 'enabled', observedAt: new Date().toISOString(),
};

describe('VantageStatusPanel', () => {
  it('distingue le refus de provisioning des droits confirmés par le compte authentifié', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ ...confirmed, provisioning: null,
      accountServer: 'VantageMarkets-Live 6', provisioningStatus: 'scope_denied' })));
    await mount(); await refresh();
    expect(container.textContent).toContain('Lecture du compte confirmée');
    expect(container.textContent).toContain('Droits de trading fournisseur : confirmés');
    expect(container.textContent).not.toContain('DEPLOYED');
    expect(container.textContent).toContain('Marge disponible');
  });
  it('affiche séparément les montants et le statut fournisseur confirmés', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json(confirmed)));
    await mount();
    await refresh();
    expect(container.textContent).toContain('Connecté · MIDAS-Vantage-MT4-RO');
    expect(container.textContent).toContain('Solde');
    expect(container.textContent).toContain('Équité');
    expect(container.textContent).toContain('Marge disponible');
    expect(container.textContent).toContain('Positions / deals 30 j : 0 / 0');
    expect(container.textContent).toContain('cette vérification n’active pas le trading réel');
  });

  it('retire le dernier snapshot si une relecture fournisseur échoue', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json(confirmed))
      .mockResolvedValueOnce(Response.json({ status: 'unavailable' }, { status: 503 }));
    vi.stubGlobal('fetch', fetchMock);
    await mount();
    await refresh();
    expect(container.textContent).toContain('Connecté');
    await refresh();
    expect(container.textContent).not.toContain('Connecté ·');
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('État inconnu');
  });
});
