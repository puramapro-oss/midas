import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { adaptCoordinatorObservation, buildMidasModesView } from '@/lib/ai/midas-mode-adapters';
import type { CoordinatorDecision } from '@/lib/agents/types';
import MidasModesPanel from './MidasModesPanel';

let root: Root, container: HTMLDivElement;
beforeEach(() => {
  vi.useFakeTimers(); vi.setSystemTime(2000);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', vi.fn(() => { throw new Error('NO_PROVIDER_OR_ORDER_ACCESS'); }));
  container = document.createElement('div'); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); vi.useRealTimers(); });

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
  expect(container.querySelectorAll('#midas-mode-result li')).toHaveLength(5);
  expect(container.textContent).toContain('Version du guide Jev et droits d’utilisation à qualifier');
  expect(container.textContent).not.toContain('restent à fournir');
  expect(container.textContent).toContain('Rôles, entrées et sorties des six bots');
  await act(async () => choices[2].click());
  expect(container.querySelector('h2')?.textContent).toBe('Multi-IA Comparatif');
  expect(container.querySelectorAll('#midas-mode-result li')).toHaveLength(1);
  expect(fetch).not.toHaveBeenCalled();
  expect(container.querySelector('form, button, a')).toBeNull();
});

it('announces an absent mode contract without falling back to another mode', async () => {
  const view = buildMidasModesView(null); view.modes.shift();
  await act(async () => root.render(<MidasModesPanel view={view} />));
  expect(container.querySelector('#midas-mode-result [role=alert]')?.textContent).toBe('Contrat de mode indisponible.');
});

// Synthetic server observations exercise rendering only. They do not constitute
// provider-call, authenticated-browser or broker qualification evidence.
const connected = { state: 'connected' as const, errorCode: null, observedAt: 2000 };
const context = { ownerId: 'synthetic-owner', pair: 'BTC/USDT', inputSha256: 'a'.repeat(64),
  marketAsOf: 1000, now: 2000, maxAgeMs: 1000 };
function observation(model: string) {
  const decision: CoordinatorDecision = {
    action: 'hold', pair: context.pair, composite_score: 0, confidence: 0,
    entry_price: 0, stop_loss: 0, take_profit: 0, position_size_pct: 0,
    strategy: 'education_only', reasoning: 'PRIVATE_REASONING', risk_reward_ratio: 0,
    approved_by_shield: false, created_at: 1500,
    agent_results: [{ agent_name: 'technical', signal: 'bullish', score: 0.2, confidence: 0.5,
      reasoning: 'PRIVATE_AGENT_BODY', data: { available: true }, timestamp: new Date(1500) }],
    analysis_evidence: { availability: 'available', confidence_kind: 'heuristic_uncalibrated',
      completion_verified: false, model_status: 'returned_unverified',
      price_state: 'not_applicable_education_only', latency: { local_total_ms: 1, provider_ms: null } },
  };
  return adaptCoordinatorObservation({ ownerId: context.ownerId, provider: 'synthetic', model,
    inputSha256: context.inputSha256, marketAsOf: 1000, observedAt: 2000 }, decision);
}

it('renders admitted autonomous scores with UTC provenance and explicit confidence limits', async () => {
  await act(async () => root.render(<MidasModesPanel view={buildMidasModesView(context, [observation('coordinator')], connected, 'synthetic')} />));
  expect(container.querySelector('h2')?.textContent).toBe('Autonome');
  expect(container.textContent).toContain('Analyse disponible');
  expect(container.querySelector('time')?.dateTime).toBe('1970-01-01T00:00:01.000Z');
  expect(container.textContent).toContain(context.inputSha256);
  expect(container.querySelector('caption')?.textContent).toContain('confiance heuristique non calibrée');
  expect(container.querySelector('caption')?.textContent).toContain('Appels modèles non vérifiés indépendamment');
  expect(container.querySelectorAll('tbody tr')).toHaveLength(1);
  expect(container.querySelector('tbody th')?.textContent).toBe('synthetic / coordinator — fixture synthétique');
  expect(container.querySelector('td')?.textContent).toBe('0.200');
  expect(container.textContent).not.toMatch(/PRIVATE_|synthetic-owner/);
  expect(fetch).not.toHaveBeenCalled();
});

it('renders the comparable model rows and clears them when switching to the unavailable Jev mode', async () => {
  await act(async () => root.render(<MidasModesPanel view={buildMidasModesView(context,
    [observation('z-model'), observation('a-model')], connected, 'synthetic')} />));
  const choices = container.querySelectorAll<HTMLInputElement>('input');
  // A comparative set cannot silently become an autonomous coordinator.
  expect(container.querySelector('table')).toBeNull();
  await act(async () => choices[2].click());
  expect(container.querySelector('h2')?.textContent).toBe('Multi-IA Comparatif');
  expect([...container.querySelectorAll('tbody th')].map(cell => cell.textContent))
    .toEqual(['synthetic / a-model — fixture synthétique', 'synthetic / z-model — fixture synthétique']);
  await act(async () => choices[1].click());
  expect(container.querySelector('#midas-mode-result table, #midas-mode-result time')).toBeNull();
  expect(container.textContent).not.toContain(context.inputSha256);
  expect(container.textContent).toContain('La méthode Jev et le contrat Grok restent à qualifier.');
  expect(fetch).not.toHaveBeenCalled();
});

it.each(['owner', 'stale'] as const)('does not render %s observations or market provenance', async kind => {
  const value = observation('coordinator');
  if (kind === 'owner') value.ownerId = 'foreign-owner';
  const view = buildMidasModesView(kind === 'stale' ? { ...context, now: 9000 } : context, [value], connected, 'synthetic');
  await act(async () => root.render(<MidasModesPanel view={view} />));
  expect(container.textContent).toContain('Indisponible');
  expect(container.querySelector('table, time')).toBeNull();
  expect(container.textContent).not.toMatch(/foreign-owner|PRIVATE_|synthetic \/ coordinator/);
  expect(container.textContent).not.toContain(context.inputSha256);
  expect(fetch).not.toHaveBeenCalled();
});


it('expires visible scores and snapshot states after the freshness deadline', async () => {
  const view = buildMidasModesView(context, [observation('coordinator')], connected, 'synthetic');
  await act(async () => root.render(<MidasModesPanel view={view} />));
  expect(container.querySelector('table')).not.toBeNull();
  await act(async () => vi.advanceTimersByTimeAsync(2));
  expect(container.querySelector('table, time')).toBeNull();
  expect(container.querySelector('[role=status]')?.getAttribute('data-state')).toBe('unavailable');
  expect(container.textContent).toContain('Résultats masqués : instantané périmé.');
  expect(fetch).not.toHaveBeenCalled();
});

it('labels synthetic inputs independently of provider identity and distinguishes unknown quota from a balance', async () => {
  const value = observation('fixture'); value.provider = 'openai';
  await act(async () => root.render(<MidasModesPanel view={buildMidasModesView(context, [value], connected, 'synthetic')} />));
  expect(container.querySelector('tbody th')?.textContent).toBe('openai / fixture — fixture synthétique');
  expect(container.textContent).toContain('Données synthétiques de test');
  expect(container.textContent).toContain('Quota fournisseur');
  expect(container.textContent).toContain('Inconnu — non fourni par le serveur');
  expect(container.textContent).toContain('Derniers états serveur');
  expect(container.textContent).not.toContain('Historique de lecture');
});
