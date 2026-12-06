import { describe, expect, it, vi } from 'vitest';

const service = vi.hoisted(() => ({ createServiceClient: vi.fn() }));
vi.mock('@/lib/supabase/server', () => service);
import { cancelAuthorizedLiveIntent } from './cancel';

describe('live cancellation boundary', () => {
  it('never reads the ledger or provider while live authority is disabled', async () => {
    await expect(cancelAuthorizedLiveIntent('owner', 'owner:kraken:12345678', { LIVE_TRADING_ENABLED: 'false' }))
      .resolves.toMatchObject({ state: 'rejected', reason: 'LIVE_TRADING_DISABLED' });
    expect(service.createServiceClient).not.toHaveBeenCalled();
  });
});
