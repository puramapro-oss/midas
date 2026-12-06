import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import UserMenu from './UserMenu';
import ProfilTab from '../settings/ProfilTab';

const { logout } = vi.hoisted(() => ({ logout: vi.fn() }));
vi.mock('@/lib/supabase/logout', () => ({ signOutAndClearLocalSession: logout }));
vi.mock('../settings/PasswordChangeForm', () => ({ default: () => null }));
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

for (const kind of ['menu', 'profile'] as const) {
  it(`${kind}: waits for SDK/local cleanup before the hard redirect`, async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const location = { href: 'https://midas.test/dashboard', origin: 'https://midas.test' };
    const browserWindow = window;
    vi.stubGlobal('window', new Proxy(browserWindow, { get(target, key) { return key === 'location' ? location : Reflect.get(target, key); } }));
    let settle!: () => void;
    logout.mockImplementation(() => new Promise<void>((resolve) => { settle = resolve; }));
    const container = document.createElement('div'); document.body.append(container);
    const root = createRoot(container);
    try {
      await act(async () => root.render(kind === 'menu' ? <UserMenu profile={null}/> : <ProfilTab fullName="Synthetic" setFullName={() => {}} email="qa@example.invalid" plan="free"/>));
      if (kind === 'menu') await act(async () => (container.querySelector('button')!).click());
      const button = container.querySelector(`[data-testid="${kind === 'menu' ? 'signout-button' : 'settings-signout-button'}"]`) as HTMLButtonElement;
      expect(button).not.toBeNull();
      await act(async () => button.click());
      expect(logout).toHaveBeenCalledTimes(1);
      expect(location.href).toBe('https://midas.test/dashboard');
      await act(async () => settle());
      expect(location.href).toBe('/login');
    } finally { await act(async () => root.unmount()); container.remove(); }
  });
}
