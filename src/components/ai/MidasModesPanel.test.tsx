import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { buildMidasModesView } from '@/lib/ai/midas-mode-adapters';
import MidasModesPanel from './MidasModesPanel';

let root: Root, container: HTMLDivElement;
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', vi.fn(() => { throw new Error('NO_PROVIDER_OR_ORDER_ACCESS'); }));
  container = document.createElement('div'); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });

it('offers all three named modes with native labels and an announced unavailable state', async () => {
  await act(async () => root.render(<MidasModesPanel view={buildMidasModesView(null)} />));
  expect(container.querySelector('h1')?.textContent).toBe('Modes MIDAS');
  const choices = container.querySelectorAll<HTMLInputElement>('input[type=radio]');
  expect(choices).toHaveLength(3);
  expect(choices[0].checked).toBe(true);
  for (const choice of choices) {
    expect(choice.closest('label')?.textContent?.length).toBeGreaterThan(5);
    expect(document.getElementById(choice.getAttribute('aria-controls')!)).not.toBeNull();
  }
  expect(container.querySelector('[aria-live=polite]')?.textContent).toContain('Indisponible');
  expect(container.querySelector('table')).toBeNull();
  expect(fetch).not.toHaveBeenCalled();
});

it('selection displays the missing Jev contract and comparative requirements without saving or trading', async () => {
  await act(async () => root.render(<MidasModesPanel view={buildMidasModesView(null)} />));
  const choices = container.querySelectorAll<HTMLInputElement>('input');
  await act(async () => choices[1].click());
  expect(container.querySelector('h2')?.textContent).toBe('Jev + Grok Crypto');
  expect(container.querySelectorAll('li')).toHaveLength(5);
  expect(container.textContent).toContain('Rôles, entrées et sorties des six bots');
  await act(async () => choices[2].click());
  expect(container.querySelector('h2')?.textContent).toBe('Multi-IA Comparatif');
  expect(container.querySelectorAll('li')).toHaveLength(1);
  expect(fetch).not.toHaveBeenCalled();
  expect(container.querySelector('form, button, a')).toBeNull();
});

it('announces an absent mode contract without falling back to another mode', async () => {
  const view = buildMidasModesView(null); view.modes.shift();
  await act(async () => root.render(<MidasModesPanel view={view} />));
  expect(container.querySelector('[role=alert]')?.textContent).toBe('Contrat de mode indisponible.');
});
