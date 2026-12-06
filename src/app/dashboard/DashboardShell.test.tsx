import React, { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  auth: { user: { id: 'alice' } as { id: string } | null, loading: false, profile: null as { onboarding_completed: boolean; tutorial_completed?: boolean } | null },
  reduced: true, replace: vi.fn(), single: vi.fn(),
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => mocks.auth }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: mocks.replace }) }));
vi.mock('framer-motion', () => ({ MotionConfig: ({ children }: { children: React.ReactNode }) => children, useReducedMotion: () => mocks.reduced }));
vi.mock('@/components/layout/Sidebar', () => ({ default: () => null }));
vi.mock('@/components/layout/Header', () => ({ default: () => null }));
vi.mock('@/components/layout/BottomNav', () => ({ default: () => null }));
vi.mock('@/components/chat/ChatModal', () => ({ default: () => null }));
vi.mock('@/components/shared/DisclaimerBanner', () => ({ default: () => null }));
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({ from: () => ({ select: () => ({ eq: () => ({ single: mocks.single }) }) }) }) }));
vi.mock('next/dynamic', () => ({ default: (loader: () => unknown) => {
  const name = loader.toString().match(/shared\/(\w+)/)?.[1] ?? 'dynamic';
  return function DynamicStub({ children }: { children?: React.ReactNode }) { return <div data-module={name}>{children}</div>; };
} }));
import DashboardShell from './DashboardShell';

function PrivateDraft() {
  const [draft, setDraft] = useState('');
  return <input aria-label="Brouillon privé" value={draft} onChange={event => setDraft(event.target.value)} />;
}
let root: Root, container: HTMLDivElement;
beforeEach(() => {
  vi.clearAllMocks(); vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  mocks.auth.user = { id: 'alice' }; mocks.auth.loading = false; mocks.reduced = true;
  mocks.auth.profile = null;
  container = document.createElement('div'); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });
const render = () => act(async () => root.render(<DashboardShell><PrivateDraft /></DashboardShell>));

it('retire le contenu privé sans session puis réinitialise le brouillon lors du changement de compte', async () => {
  await render();
  await act(async () => {
    const input = container.querySelector('input')!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'privé Alice');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  mocks.auth.loading = true; await render();
  expect(container.querySelector('input')?.value).toBe('privé Alice');
  mocks.auth.loading = false; mocks.auth.user = { id: 'bob' }; await render();
  expect(container.querySelector('input')?.value).toBe('');
  mocks.auth.user = null; await render();
  expect(container.querySelector('input')).toBeNull(); expect(container.querySelector('[role="alert"]')).not.toBeNull();
  expect(container.querySelector('a')?.getAttribute('href')).toBe('/login');
  mocks.auth.loading = true; await render(); expect(container.querySelector('[role="status"]')).not.toBeNull();
});

it('ne monte pas les effets ambiants lorsque la réduction des animations est demandée', async () => {
  await render();
  for (const name of ['ParticleBackground', 'SubconsciousEngine', 'CinematicIntro']) expect(container.querySelector(`[data-module="${name}"]`)).toBeNull();
  expect(container.querySelector('input')).not.toBeNull();
  mocks.reduced = false; await render();
  expect(container.querySelector('[data-module="ParticleBackground"]')).not.toBeNull();
  expect(container.querySelector('[data-module="SubconsciousEngine"]')).not.toBeNull();
});

it('ne confond pas une capacité tutoriel absente avec un tutoriel incomplet', async () => {
  vi.useFakeTimers();
  try {
    mocks.auth.profile = { onboarding_completed: true };
    await render(); await act(async () => vi.advanceTimersByTime(1600));
    expect(mocks.single).not.toHaveBeenCalled();
    expect(container.querySelector('[data-module="TutorialOverlay"]')).toBeNull();
    mocks.auth.profile = { onboarding_completed: true, tutorial_completed: false };
    await render(); await act(async () => vi.advanceTimersByTime(1600));
    expect(container.querySelector('[data-module="TutorialOverlay"]')).not.toBeNull();
  } finally { vi.useRealTimers(); }
});
