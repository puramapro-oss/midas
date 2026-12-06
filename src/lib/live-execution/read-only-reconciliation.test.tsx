import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ exchange: vi.fn(), service: vi.fn(), decrypt: vi.fn(), meta: vi.fn() }));
vi.mock('@/lib/exchange/ccxt-client', () => ({ createExchangeClient: mocks.exchange }));
vi.mock('@/lib/exchange/encryption', () => ({ decrypt: mocks.decrypt }));
vi.mock('@/lib/supabase/server', () => ({ createServiceClient: mocks.service }));
vi.mock('./provider-transports', () => ({ createMetaApiTradeTransport: mocks.meta }));
import { loadReadOnlyReconciliation } from './read-only-reconciliation';
import type { LiveExecutionRecord } from './types';
const env = { MIDAS_PERSONAL_OWNER_ID: 'owner', KRAKEN_API_KEY: 'fake-key', KRAKEN_API_SECRET: 'fake-secret',
  METAAPI_ACCOUNT_ID: 'fake-account', METAAPI_TOKEN: 'fake-token', METAAPI_REGION: 'london' };
const record: LiveExecutionRecord = { state: 'submitted', providerOrderId: 'K-1', updatedAt: 1000,
  intent: { ownerId: 'owner', credentialOwnerId: 'owner', provider: 'kraken', idempotencyKey: 'intent-0001',
    symbol: 'BTC/USD', side: 'buy', type: 'market', quantity: 1, expectedPrice: 100, stopLoss: 90, takeProfit: 120 } };
beforeEach(() => vi.resetAllMocks());
describe('original account read-only observer', () => {
  it('refuses another user before personal credential access', async () => {
    await expect(loadReadOnlyReconciliation('client', 'kraken', null, env)).rejects.toThrow('SYSTEM_OWNER_MISMATCH');
    expect(mocks.exchange).not.toHaveBeenCalled(); expect(mocks.service).not.toHaveBeenCalled();
  });
  it('exposes only reconciliation and cleanup for Kraken', async () => {
    const fetchOrder = vi.fn().mockResolvedValue({ id: 'K-1', status: 'open' }), createOrder = vi.fn(), cancelOrder = vi.fn();
    mocks.exchange.mockReturnValue({ fetchOrder, createOrder, cancelOrder, close: vi.fn() });
    const observer = await loadReadOnlyReconciliation('owner', 'kraken', null, env);
    await observer.reconcile(record); expect(Object.keys(observer).sort()).toEqual(['close', 'reconcile']);
    expect(fetchOrder).toHaveBeenCalledWith('K-1', 'BTC/USD');
    expect(createOrder).not.toHaveBeenCalled(); expect(cancelOrder).not.toHaveBeenCalled();
  });
  it('exposes only an order read for MetaApi even with a read-only token', async () => {
    const readOrder = vi.fn().mockResolvedValue({ id: 'K-1', state: 'ORDER_STATE_PLACED' }), trade = vi.fn();
    mocks.meta.mockReturnValue({ readOrder, trade });
    const observer = await loadReadOnlyReconciliation('owner', 'metaapi', null, env);
    await observer.reconcile({ ...record, intent: { ...record.intent, provider: 'metaapi' } });
    expect(Object.keys(observer)).toEqual(['reconcile']); expect(trade).not.toHaveBeenCalled();
  });
  it.each(['missing', 'other-user', 'other-provider', 'demo'])('refuses a mismatching client connection: %s', async kind => {
    const connection = { id: 'conn', user_id: kind === 'other-user' ? 'other' : 'client',
      provider: kind === 'other-provider' ? 'metaapi' : 'kraken', environment: kind === 'demo' ? 'demo' : 'mainnet_readonly' };
    const query = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue({ data: kind === 'missing' ? null : connection, error: null }) };
    mocks.service.mockReturnValue({ schema: () => ({ from: () => query }) });
    await expect(loadReadOnlyReconciliation('client', 'kraken', 'conn', env)).rejects.toThrow('ACCOUNT_UNAVAILABLE');
    expect(mocks.decrypt).not.toHaveBeenCalled(); expect(mocks.exchange).not.toHaveBeenCalled();
  });
  it('uses only the original client connection, with no personal fallback', async () => {
    const query = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), maybeSingle: vi.fn().mockResolvedValue({
      data: { id: 'conn', user_id: 'client', provider: 'kraken', environment: 'mainnet_readonly',
        identifier_encrypted: 'encrypted-key', identifier_iv: 'iv1', secret_encrypted: 'encrypted-secret', secret_iv: 'iv2' }, error: null }) };
    mocks.service.mockReturnValue({ schema: () => ({ from: () => query }) });
    mocks.decrypt.mockReturnValueOnce('client-key').mockReturnValueOnce('client-secret');
    mocks.exchange.mockReturnValue({ fetchOrder: vi.fn() });
    await loadReadOnlyReconciliation('client', 'kraken', 'conn', env);
    expect(mocks.exchange).toHaveBeenCalledWith('kraken', { apiKey: 'client-key', secret: 'client-secret', testnet: false });
    expect(query.eq).toHaveBeenCalledWith('user_id', 'client');
  });
});
