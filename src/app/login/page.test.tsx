import React, { act } from 'react';
import { renderToString } from 'react-dom/server';
import { hydrateRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';

const { signIn, push } = vi.hoisted(() => ({
  signIn: vi.fn(async () => ({ error: null })), push: vi.fn(),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams('next=/dashboard/paper'),
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({
  signIn, signInWithGoogle: vi.fn(), user: null, session: null, loading: false,
}) }));
vi.mock('@/lib/supabase/client', () => ({ createClient: vi.fn() }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('next/link', () => ({ default: ({ prefetch: _prefetch, ...props }: React.ComponentProps<'a'> & { prefetch?: boolean }) => <a {...props} /> }));
import LoginPage from './page';

let root: Root | undefined;
let container: HTMLDivElement | undefined;
afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  container?.remove(); root = undefined; container = undefined;
  vi.unstubAllGlobals(); vi.clearAllMocks();
});

it('keeps SSR credentials and authentication actions disabled until hydration, then retains both inputs and submits them once', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  for (const name of ['localStorage', 'sessionStorage']) {
    const values = new Map<string, string>();
    vi.stubGlobal(name, { getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => { values.set(key, value); },
      removeItem: (key: string) => { values.delete(key); } });
  }
  container = document.createElement('div');
  container.innerHTML = renderToString(<LoginPage />);
  document.body.append(container);
  const controls = ['email-input', 'password-input', 'toggle-password', 'remember-me-checkbox', 'login-button', 'google-button'];
  const control = (id: string) => container!.querySelector<HTMLInputElement | HTMLButtonElement>(`[data-testid="${id}"]`)!;
  for (const id of controls) expect(control(id).disabled, `SSR ${id}`).toBe(true);
  expect(signIn).not.toHaveBeenCalled();
  const hydrationErrors: unknown[] = [];
  await act(async () => { root = hydrateRoot(container!, <LoginPage />, { onRecoverableError: error => hydrationErrors.push(error) }); });
  expect(hydrationErrors).toEqual([]);
  for (const id of controls) expect(control(id).disabled, `hydrated ${id}`).toBe(false);
  const credentials = { 'email-input': 'synthetic@example.invalid', 'password-input': 'synthetic-password-only' };
  for (const [id, value] of Object.entries(credentials)) {
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(control(id), value);
      control(id).dispatchEvent(new Event('input', { bubbles: true }));
    });
  }
  for (const [id, value] of Object.entries(credentials)) expect(control(id).value).toBe(value);
  await act(async () => container!.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
  expect(signIn).toHaveBeenCalledExactlyOnceWith(credentials['email-input'], credentials['password-input']);
  expect(push).toHaveBeenCalledExactlyOnceWith('/dashboard/paper');
});
