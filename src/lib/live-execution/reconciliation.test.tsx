import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ createServiceClient: vi.fn(), load: vi.fn(), mark: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({ createServiceClient: mocks.createServiceClient }));
vi.mock('./read-only-reconciliation', () => ({ loadReadOnlyReconciliation: mocks.load }));
vi.mock('./postgres-ledger', () => ({ PostgresLiveExecutionLedger: class { mark = mocks.mark; } }));
import { reconcilePendingLiveIntents } from './reconciliation';

const intent = { ownerId: 'owner-a', credentialOwnerId: 'owner-a', provider: 'kraken', idempotencyKey: 'intent-0001',
  symbol: 'BTC/USD', side: 'sell', type: 'market', quantity: 1, expectedPrice: 100, stopLoss: 0, takeProfit: 0, operation: 'close' };
const row = { durable_key: 'owner-a:kraken:intent-0001', user_id: 'owner-a', provider: 'kraken', broker_connection_id: null,
  intent, state: 'submitted', provider_order_id: 'K-1', receipt: null, updated_at: '2026-10-17T00:00:00Z' };
const receipt = { providerOrderId: 'K-1', clientOrderId: 'intent-0001', status: 'filled', filledQuantity: 1,
  averagePrice: 100, fees: 0.1, observedAt: 1000 };
function database(rows: unknown[], error: unknown = null, count = 0) {
  const query = { select: vi.fn().mockReturnThis(), in: vi.fn().mockReturnThis(), not: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(),
    limit: vi.fn().mockResolvedValue({ data: rows, error }), is: vi.fn().mockResolvedValue({ count, error }) };
  mocks.createServiceClient.mockReturnValue({ schema: () => ({ from: () => query }) });
  return query;
}
beforeEach(() => { vi.clearAllMocks(); mocks.mark.mockResolvedValue({}); });

describe('read-only reconciliation independent of order permission', () => {
  it('observes and journals an existing order while trading is disabled', async () => {
    database([row]); const reconcile = vi.fn().mockResolvedValue(receipt), close = vi.fn().mockResolvedValue(undefined);
    mocks.load.mockResolvedValue({ reconcile, close });
    expect(await reconcilePendingLiveIntents({ LIVE_TRADING_ENABLED: 'false' }))
      .toMatchObject({ enabled: false, mode: 'observation_only', processed: 1, unknown: 0 });
    expect(reconcile).toHaveBeenCalledOnce(); expect(close).toHaveBeenCalledOnce();
    expect(mocks.mark).toHaveBeenCalledWith(row.durable_key, 'confirmed', receipt);
  });
  it('does not access credentials when the journal is empty', async () => {
    database([]); expect(await reconcilePendingLiveIntents({})).toMatchObject({ processed: 0, unknown: 0 });
    expect(mocks.load).not.toHaveBeenCalled();
  });
  it('does not change reservations or unknown submissions without a provider order ID', async () => {
    const query = database([{ ...row, state: 'prepared', provider_order_id: null },
      { ...row, state: 'unknown', provider_order_id: null }], null, 2);
    expect(await reconcilePendingLiveIntents({})).toMatchObject({ unknown: 2, unresolvedWithoutProviderId: 2 });
    expect(query.in).toHaveBeenCalledWith('state', ['submitted', 'unknown']);
    expect(query.not).toHaveBeenCalledWith('provider_order_id', 'is', null);
    expect(mocks.load).not.toHaveBeenCalled();
    expect(mocks.mark).not.toHaveBeenCalled();
  });
  it('isolates a failed provider and continues processing other accounts', async () => {
    database([row, { ...row, durable_key: 'owner-b:kraken:intent-0001', user_id: 'owner-b',
      intent: { ...intent, ownerId: 'owner-b', credentialOwnerId: 'owner-b' } }]);
    mocks.load.mockRejectedValueOnce(new Error('timeout')).mockResolvedValueOnce({ reconcile: vi.fn().mockResolvedValue(receipt) });
    expect(await reconcilePendingLiveIntents({})).toMatchObject({ processed: 2, unknown: 1 });
    expect(mocks.mark).toHaveBeenCalledWith(row.durable_key, 'unknown');
  });
  it.each([
    { user_id: 'other-owner' }, { provider: 'metaapi' }, { durable_key: 'other-key' },
    { intent: { ...intent, credentialOwnerId: 'other-owner' } }, { intent: { ...intent, quantity: NaN } },
  ])('rejects inconsistent durable identity before reading credentials', async change => {
    database([{ ...row, ...change }]);
    expect(await reconcilePendingLiveIntents({})).toMatchObject({ processed: 1, unknown: 1 });
    expect(mocks.load).not.toHaveBeenCalled(); expect(mocks.mark).not.toHaveBeenCalled();
  });
  it('reports a database failure rather than a healthy empty cycle', async () => {
    database([], { code: 'unavailable' }); await expect(reconcilePendingLiveIntents({})).rejects.toThrow('LEDGER_UNAVAILABLE');
  });
});


describe('reconciliation scheduling on the single application instance', () => {
  it('does not start another provider read while the previous HTTP request is still processing', async () => {
    database([row]);
    const finishes: Array<(value: typeof receipt) => void> = [];
    const reconcile = vi.fn(() => new Promise<typeof receipt>(resolve => { finishes.push(resolve); }));
    mocks.load.mockResolvedValue({ reconcile });
    const first = reconcilePendingLiveIntents({});
    await vi.waitFor(() => expect(reconcile).toHaveBeenCalledOnce());
    const second = reconcilePendingLiveIntents({});
    await Promise.resolve(); await Promise.resolve();
    // Settle the existing request before assertions, including on an unfixed implementation.
    finishes.forEach(finish => finish(receipt));
    const secondResult = await Promise.race([second, Promise.resolve({ busy: false })]);
    expect(secondResult).toMatchObject({ busy: true, processed: 0 });
    expect(await first).toMatchObject({ processed: 1 });
    expect(mocks.load).toHaveBeenCalledOnce();
  });
  it('yields remaining rows after the observation time budget without changing their state', async () => {
    database([row, { ...row, durable_key: 'owner-b:kraken:intent-0001', user_id: 'owner-b',
      intent: { ...intent, ownerId: 'owner-b', credentialOwnerId: 'owner-b' } }]);
    const now = vi.spyOn(performance, 'now').mockReturnValue(0);
    mocks.load.mockResolvedValue({ reconcile: vi.fn(async () => { now.mockReturnValue(9000); return receipt; }) });
    try {
      expect(await reconcilePendingLiveIntents({})).toMatchObject({ processed: 1, deferred: 1, unknown: 0 });
      expect(mocks.load).toHaveBeenCalledOnce(); expect(mocks.mark).toHaveBeenCalledTimes(1);
    } finally { now.mockRestore(); }
  });
});
