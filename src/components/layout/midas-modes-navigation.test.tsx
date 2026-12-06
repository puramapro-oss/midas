import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import Sidebar from './Sidebar';
import BottomNav from './BottomNav';

vi.mock('next/navigation', () => ({ usePathname: () => '/dashboard/modes' }));

for (const [name, Component] of [['desktop', Sidebar], ['mobile', BottomNav]] as const) {
  it(`${name}: connects the existing dashboard to all three analysis modes without prefetch or mutation`, async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('fetch', vi.fn(() => { throw new Error('NETWORK_FORBIDDEN'); }));
    const container = document.createElement('div'); document.body.append(container);
    const root = createRoot(container);
    try {
      await act(async () => root.render(<Component />));
      const modes = container.querySelector<HTMLAnchorElement>('a[href="/dashboard/modes"]');
      expect(modes).not.toBeNull();
      expect(modes?.getAttribute('aria-current')).toBe('page');
      expect(modes?.textContent).toContain('Modes');
      expect(container.querySelector('a[href="/dashboard/chat"]')).not.toBeNull();
      expect(container.querySelector('a[href="/dashboard/help"]')).not.toBeNull();
      expect(fetch).not.toHaveBeenCalled();
    } finally {
      await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals();
    }
  });
}
