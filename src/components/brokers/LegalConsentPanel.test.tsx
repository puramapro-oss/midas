import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LegalConsentPanel } from './LegalConsentPanel';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
async function mount(network: ReturnType<typeof vi.fn>) {
  vi.stubGlobal('fetch', network); container = document.createElement('div'); document.body.append(container);
  root = createRoot(container); await act(async () => root.render(<LegalConsentPanel />));
}
afterEach(async () => { if (root) await act(async () => root.unmount()); container?.remove(); vi.unstubAllGlobals(); });

describe('explicit legal acceptance', () => {
  it('loads status without recording consent and requires a deliberate confirmation', async () => {
    const network = vi.fn().mockResolvedValue(Response.json({ pendingDocs: ['cgu', 'cgv', 'confidentialite'] }));
    await mount(network);
    expect(network).toHaveBeenCalledTimes(1);
    expect((container.querySelector('input') as HTMLInputElement).checked).toBe(false);
    expect((container.querySelector('button') as HTMLButtonElement).disabled).toBe(true);
    expect([...container.querySelectorAll('a')].map(a => a.getAttribute('href')))
      .toEqual(['/legal/cgu', '/legal/cgv', '/legal/privacy']);
  });
  it('records only requested legal documents after the click, with no trading mutation', async () => {
    const network = vi.fn().mockResolvedValueOnce(Response.json({ pendingDocs: ['cgu', 'cgv', 'confidentialite'] }))
      .mockResolvedValueOnce(Response.json({ ok: true })).mockResolvedValueOnce(Response.json({ ok: true }))
      .mockResolvedValueOnce(Response.json({ ok: true })).mockResolvedValueOnce(Response.json({ pendingDocs: [] }));
    await mount(network);
    await act(async () => (container.querySelector('input') as HTMLInputElement).click());
    await act(async () => (container.querySelector('button') as HTMLButtonElement).click());
    const writes = network.mock.calls.filter(([, init]) => init.method === 'POST');
    expect(writes.map(([url, init]) => [url, JSON.parse(init.body)])).toEqual([
      ['/api/legal/accept', { docType: 'cgu' }], ['/api/legal/accept', { docType: 'cgv' }],
      ['/api/legal/accept', { docType: 'confidentialite' }],
    ]);
    expect(container.textContent).toContain('Acceptations légales enregistrées');
  });
  it('never shows success when persistence fails', async () => {
    const network = vi.fn().mockResolvedValueOnce(Response.json({ pendingDocs: ['cgu'] }))
      .mockResolvedValueOnce(Response.json({ error: 'unavailable' }, { status: 503 }));
    await mount(network);
    await act(async () => (container.querySelector('input') as HTMLInputElement).click());
    await act(async () => (container.querySelector('button') as HTMLButtonElement).click());
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('non confirmée');
    expect(container.textContent).not.toContain('Acceptations légales enregistrées');
  });
});
