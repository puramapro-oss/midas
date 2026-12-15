import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import NotificationBell from './NotificationBell';
vi.mock('@/hooks/useNotificationSession', () => ({
  useNotificationSession: () => ({ accountId: 'synthetic-account', generation: 1 }),
}));
let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => new Response(JSON.stringify({
    notifications: [{ id: 'synthetic', title: '<img src=x onerror=alert(1)>', body: '<script>secret</script>', read: false, created_at: '2026-10-25T00:00:00Z' }], unread: 1,
  }), { status: 200 })));
  container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
  await act(async () => root.render(<NotificationBell />));
  await act(async () => container.querySelector<HTMLButtonElement>('[data-testid="notification-bell"]')!.click());
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });
for (const selector of ['[data-testid="notification-mark-all"]', '[aria-label^="Marquer lu : "]']) {
  for (const mode of ['http', 'network', 'unconfirmed']) {
    it(`${selector} preserves unread state and reports ${mode} failure`, async () => {
      if (mode === 'network') vi.mocked(fetch).mockRejectedValueOnce(new Error('SYNTHETIC_PRIVATE_DETAIL'));
      else vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ error: 'SYNTHETIC_PRIVATE_DETAIL' }), { status: mode === 'http' ? 503 : 200 }));
      await act(async () => container.querySelector<HTMLButtonElement>(selector)!.click());
      expect(container.querySelector('[data-testid="notification-badge"]')?.textContent).toBe('1');
      expect(container.querySelector('[role="alert"]')).not.toBeNull();
      expect(container.textContent).not.toContain('SYNTHETIC_PRIVATE_DETAIL');
      expect(container.querySelector<HTMLButtonElement>('[data-testid="notification-mark-all"]')?.disabled).toBe(false);
    });
  }
}
it('renders external notification title and body as text, never HTML', () => {
  expect(container.querySelector('img')).toBeNull(); expect(container.querySelector('script')).toBeNull();
  expect(container.textContent).toContain('<img src=x onerror=alert(1)>');
});
it('changes unread state only after server confirmation', async () => {
  vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), { status: 200 }));
  vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ notifications: [], unread: 0 }), { status: 200 }));
  await act(async () => container.querySelector<HTMLButtonElement>('[data-testid="notification-mark-all"]')!.click());
  expect(container.querySelector('[data-testid="notification-badge"]')).toBeNull();
});
