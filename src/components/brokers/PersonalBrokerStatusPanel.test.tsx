import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PersonalBrokerStatusPanel } from './PersonalBrokerStatusPanel';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let root: ReturnType<typeof createRoot>;
let container: HTMLDivElement;
afterEach(async () => { if (root) await act(async () => root.unmount()); container?.remove(); vi.unstubAllGlobals(); });
async function mount(fetcher: ReturnType<typeof vi.fn>) {
  vi.stubGlobal('fetch', fetcher); container = document.createElement('div'); document.body.append(container);
  root = createRoot(container); await act(async () => root.render(<PersonalBrokerStatusPanel />));
}
describe('personal connections already in the vault', () => {
  it('requires no secret and sends only a read after an explicit click', async () => {
    const network = vi.fn().mockResolvedValue(Response.json({ providers: [
      { provider: 'kraken', status: 'up', permissions: { trading: 'enabled' } },
      { provider: 'metaapi', status: 'up', permissions: { trading: 'unknown' } },
    ], ordersEnabled: false }));
    await mount(network); expect(network).not.toHaveBeenCalled(); expect(container.querySelector('input')).toBeNull();
    await act(async () => (container.querySelector('button') as HTMLButtonElement).click());
    expect(network).toHaveBeenCalledExactlyOnceWith('/api/broker-connections/personal', { cache: 'no-store' });
    expect(container.textContent).toContain('Kraken : lecture authentifiée confirmée');
    expect(container.textContent).toContain('MetaApi / Vantage : lecture authentifiée confirmée');
    expect(container.textContent).toContain('Droits de trading non confirmés');
    expect(container.textContent).toContain('Aucun ordre activé');
  });
  it('clears successful results if ownership or provider validation later fails', async () => {
    const network = vi.fn().mockResolvedValueOnce(Response.json({ providers: [
      { provider: 'kraken', status: 'up', permissions: { trading: 'enabled' } },
    ] })).mockResolvedValueOnce(Response.json({ error: 'forbidden' }, { status: 403 }));
    await mount(network);
    await act(async () => (container.querySelector('button') as HTMLButtonElement).click());
    await act(async () => (container.querySelector('button') as HTMLButtonElement).click());
    expect(container.querySelector('[role="alert"]')).not.toBeNull();
    expect(container.textContent).not.toContain('lecture authentifiée confirmée');
  });
});
