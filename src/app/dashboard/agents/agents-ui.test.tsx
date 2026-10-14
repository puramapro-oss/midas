import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import AgentsPage from './page';

let root: Root, container: HTMLDivElement;
const network = vi.fn();
const reply = (body: unknown, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
const snapshot = () => ({ ts: Date.now(), agents: [], signals: [] });
beforeEach(() => {
  vi.clearAllMocks(); vi.stubGlobal('fetch', network); vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  container = document.createElement('div'); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });
const mount = () => act(async () => root.render(<AgentsPage />));
const click = (id: string) => act(async () => (container.querySelector(`[data-testid="${id}"]`) as HTMLButtonElement).click());

it.each([403, 503])('HTTP %s is unavailable, never a verified empty bus', async status => {
  network.mockResolvedValue(reply({}, status)); await mount();
  expect(container.querySelector('[role="alert"]')).not.toBeNull();
  expect(container.querySelector('[data-testid="agents-running"]')?.textContent).toBe('Indisponible');
  expect(container.textContent).not.toContain('Aucune observation enregistrée');
});

it('200 malformed is not an empty success; a real empty snapshot is explicit', async () => {
  network.mockResolvedValueOnce(reply({})).mockResolvedValueOnce(reply(snapshot())); await mount();
  expect(container.textContent).toContain('réponse incomplète'); await click('agents-refresh');
  expect(container.textContent).toContain('Aucune observation enregistrée dans cette lecture vérifiée');
});

it('successful polling cannot erase a failed/uncertain cycle and never retries POST', async () => {
  network.mockImplementation(async (_url, options) => options?.method === 'POST' ? reply({ publication: 'unknown' }, 503) : reply(snapshot()));
  await mount(); await click('agents-run'); await click('agents-refresh');
  expect(container.textContent).toContain('Cycle non confirmé');
  expect(network.mock.calls.filter(([, options]) => options?.method === 'POST')).toHaveLength(1);
});

it('unknown and stale freshness remain visible with provenance and uncalibrated confidence', async () => {
  const now = Date.now();
  const data = snapshot() as { ts: number; agents: unknown[]; signals: unknown[] };
  data.signals = [null, new Date(now - 1000).toISOString()].map(valid_until => ({
    agent: 'macro', type: 'macro_signal', direction: 'neutral', confidence: .5, reasoning: 'Observation', ts: now,
    data: { current: true, sources: [{ source: 'https://example.invalid/public', observed_at: new Date(now - 2000).toISOString(), valid_until }] },
  }));
  network.mockResolvedValue(reply(data)); await mount();
  expect(container.textContent).toContain('Fraîcheur inconnue'); expect(container.textContent).toContain('Données périmées');
  expect(container.textContent).toContain('https://example.invalid/public'); expect(container.textContent).toContain('Confiance non calibrée');
});

it('unmount aborts status and a late response never restores an old view', async () => {
  let resolve!: (value: unknown) => void;
  network.mockReturnValue(new Promise(r => { resolve = r; })); await mount();
  const signal = network.mock.calls[0][1].signal;
  await act(async () => root.render(<p>Autre parcours</p>));
  await act(async () => resolve(reply(snapshot())));
  expect(signal.aborted).toBe(true); expect(container.textContent).toBe('Autre parcours');
});
