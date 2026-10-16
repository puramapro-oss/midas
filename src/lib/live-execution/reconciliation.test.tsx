import { describe, expect, it, vi } from 'vitest';

const service = vi.hoisted(() => ({ createServiceClient: vi.fn() }));
vi.mock('@/lib/supabase/server', () => service);
import { reconcilePendingLiveIntents } from './reconciliation';

describe('live reconciliation scheduler', () => {
  it('does not touch the database or providers while authority is disabled', async () => {
    await expect(reconcilePendingLiveIntents({ LIVE_TRADING_ENABLED: 'false' })).resolves.toEqual({
      enabled: false, reason: 'LIVE_TRADING_DISABLED', processed: 0, unknown: 0,
    });
    expect(service.createServiceClient).not.toHaveBeenCalled();
  });
});
