import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
const { reset } = vi.hoisted(() => ({ reset: vi.fn(async () => ({ error: null })) }));
vi.mock('@supabase/ssr', () => ({ createBrowserClient: () => ({ auth: { resetPasswordForEmail: reset } }) }));
vi.mock('next/link', () => ({ default: ({ prefetch, children, ...props }: React.ComponentProps<'a'> & { prefetch?: boolean }) =>
  <a {...props} data-prefetch={String(prefetch)}>{children}</a> }));
import ForgotPasswordPage from './page';
let root: Root, container: HTMLDivElement;
beforeEach(() => { vi.clearAllMocks(); vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); container = document.createElement('div'); document.body.append(container); root = createRoot(container); });
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });
it('RSC01 both recovery states keep real login links without speculative prefetch', async () => {
  await act(async () => root.render(<ForgotPasswordPage />));
  const check = (count: number) => {
    const links = container.querySelectorAll('a[href="/login"]'); expect(links).toHaveLength(count);
    for (const link of links) expect(link.getAttribute('data-prefetch')).toBe('false');
  };
  check(1);
  const input = container.querySelector('input')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'synthetic@example.invalid');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
  expect(reset).toHaveBeenCalledTimes(1); check(2);
  expect(container.textContent).toContain('Email envoye');
});
