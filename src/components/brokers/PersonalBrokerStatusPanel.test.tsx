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
const receipt = (status = 'up') => Response.json({ providers: [
  { provider: 'kraken', status: 'up', permissions: { trading: 'enabled' } },
  { provider: 'metaapi', status: 'disabled' },
  { provider: 'capital', status, permissions: { trading: 'enabled' }, accountId: 'private-account' },
], ordersEnabled: false });
describe('personal connections checked on demand', () => {
  it('requires no secret and sends only a read after an explicit click', async () => {
    const network = vi.fn().mockResolvedValue(receipt());
    await mount(network); expect(network).not.toHaveBeenCalled(); expect(container.querySelector('input')).toBeNull();
    await act(async () => (container.querySelector('button') as HTMLButtonElement).click());
    expect(network).toHaveBeenCalledExactlyOnceWith('/api/broker-connections/personal', { cache: 'no-store', headers: { 'X-Midas-Verify': 'personal' } });
    expect(container.textContent).toContain('Kraken : lecture authentifiée confirmée');
    expect(container.textContent).toContain('MetaApi / Vantage : retiré du parcours opérationnel');
    expect(container.textContent).toContain('Capital.com : lecture authentifiée confirmée. Droits de trading non confirmés.');
    expect(container.textContent).not.toContain('private-account');
    expect(container.textContent).toContain('Droits de trading non confirmés');
    expect(container.textContent).toContain('Aucun ordre activé');
  });
  it('clears successful results if ownership or provider validation later fails', async () => {
    const network = vi.fn().mockResolvedValueOnce(receipt()).mockResolvedValueOnce(Response.json({ error: 'forbidden' }, { status: 403 }));
    await mount(network);
    await act(async () => (container.querySelector('button') as HTMLButtonElement).click());
    expect(container.textContent).toContain('Capital.com : lecture authentifiée confirmée');
    await act(async () => (container.querySelector('button') as HTMLButtonElement).click());
    expect(container.querySelector('[role="alert"]')).not.toBeNull();
    expect(container.textContent).not.toContain('lecture authentifiée confirmée');
  });
  it('prevents a second session during a pending read and distinguishes unconfigured from failed', async () => {
    let finish!: (response: Response) => void;
    const network = vi.fn().mockReturnValueOnce(new Promise<Response>(resolve => { finish = resolve; }))
      .mockResolvedValueOnce(receipt('down'));
    await mount(network);
    const button = container.querySelector('button')!;
    await act(async () => button.click());
    expect(button.disabled).toBe(true);
    expect(button.textContent).toContain('Lecture en cours');
    await act(async () => button.click());
    expect(network).toHaveBeenCalledTimes(1);
    await act(async () => finish(receipt('not_configured')));
    expect(container.textContent).toContain('Capital.com : lecture indisponible, configuration serveur incomplète.');
    await act(async () => button.click());
    expect(container.textContent).toContain('Capital.com : lecture non confirmée.');
    expect(container.textContent).toContain('Kraken : lecture authentifiée confirmée');
  });
  it('rejects malformed or contradictory results without echoing private data', async () => {
    await mount(vi.fn().mockResolvedValue(Response.json({ providers: [
      { provider: 'private-account', status: 'up' },
    ], ordersEnabled: true })));
    await act(async () => container.querySelector('button')!.click());
    expect(container.querySelector('[role="alert"]')).not.toBeNull();
    expect(container.textContent).not.toContain('private-account');
  });
});
