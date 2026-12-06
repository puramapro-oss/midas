import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import DisclaimerBanner from './DisclaimerBanner';
let root: Root, container: HTMLDivElement;
beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); container = document.createElement('div'); document.body.append(container); root = createRoot(container); });
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });
it('V06 uses the readable theme foreground and preserves the complete warning and dismissal', async () => {
  await act(async () => root.render(<DisclaimerBanner />));
  const banner = container.querySelector('[data-testid="disclaimer-banner"]')!;
  expect(banner.className).toContain('text-[var(--text-primary)]');
  expect(banner.textContent).toBe('Le trading comporte des risques de perte en capital. Les performances passées ne préjugent pas des performances futures.');
  await act(async () => (banner.querySelector('button[aria-label="Fermer"]') as HTMLButtonElement).click());
  expect(container.textContent).toBe('');
});
