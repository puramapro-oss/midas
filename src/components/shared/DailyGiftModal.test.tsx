import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import DailyGiftModal from './DailyGiftModal';

vi.mock('framer-motion', () => ({
  AnimatePresence: ({ children }: { children: React.ReactNode }) => children,
  motion: new Proxy({}, {
    get: (_target, tag: string) => ({ children, ...props }: React.HTMLAttributes<HTMLElement>) =>
      React.createElement(tag, props, children),
  }),
}));

describe('DailyGiftModal transport', () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({ available: true, streak: 2 }))
      .mockResolvedValueOnce(Response.json({
        gift: { type: 'points', value: '10', label: '10 points' },
        streak: 3,
      }));
    vi.stubGlobal('fetch', fetchMock);
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('keeps the delayed availability GET alive without changing the claim POST', async () => {
    await act(async () => root.render(<DailyGiftModal />));
    expect(fetchMock).not.toHaveBeenCalled();

    await act(async () => vi.advanceTimersByTimeAsync(2000));
    expect(fetchMock).toHaveBeenNthCalledWith(1, '/api/daily-gift', { keepalive: true });

    const claimButton = Array.from(container.querySelectorAll('button'))
      .find(button => button.textContent === 'Ouvrir le coffre');
    expect(claimButton).toBeDefined();
    await act(async () => claimButton!.click());

    expect(fetchMock).toHaveBeenNthCalledWith(2, '/api/daily-gift', { method: 'POST' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
