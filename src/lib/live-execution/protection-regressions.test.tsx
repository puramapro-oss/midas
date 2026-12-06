import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LiveAdmission } from './service';
import type { LiveExecutionIntent, LiveExecutionRecord, ProviderReceipt } from './types';

const mocks = vi.hoisted(() => ({ createServiceClient: vi.fn(), loadServerLiveAdmission: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({ createServiceClient: mocks.createServiceClient }));
vi.mock('./server-admission', () => ({ loadServerLiveAdmission: mocks.loadServerLiveAdmission }));
import { KrakenExecutionAdapter } from './adapters';
import { cancelAuthorizedLiveIntent } from './cancel';
import { executeLiveIntent } from './engine';

const intent: LiveExecutionIntent = { idempotencyKey: 'personal-close-intent-with-a-long-durable-key',
  ownerId: 'owner-a', credentialOwnerId: 'owner-a', provider: 'kraken', symbol: 'BTC/USD',
  type: 'market', side: 'sell', quantity: 0.001, expectedPrice: 50_000,
  stopLoss: 0, takeProfit: 0, operation: 'close' };
const record: LiveExecutionRecord = { intent, state: 'submitted', providerOrderId: 'K1', updatedAt: 1000 };
const environment = { LIVE_TRADING_ENABLED: 'true', MIDAS_D2_DECISION: 'LIVE_APPROVED',
  NIYAMA_LIVE_EXECUTION: 'APPROVED', LIVE_TRADING_APPROVAL_REF: 'fixture:approval', MIDAS_LIVE_CONSENT_VERSION: 'v1',
  MIDAS_KRAKEN_RISK_MAX_ORDER_NOTIONAL: '100', MIDAS_KRAKEN_RISK_MAX_EXPOSURE: '200',
  MIDAS_KRAKEN_RISK_MAX_DAILY_LOSS: '20', MIDAS_KRAKEN_RISK_MAX_OPEN_POSITIONS: '3',
  MIDAS_KRAKEN_RISK_MAX_LEVERAGE: '1', MIDAS_KRAKEN_RISK_MAX_DATA_AGE_MS: '5000',
  MIDAS_KRAKEN_RISK_MAX_SPREAD_BPS: '20', MIDAS_KRAKEN_RISK_MAX_SLIPPAGE_BPS: '20' };

function setup(receipt: ProviderReceipt) {
  const query = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({ data: { intent, state: 'submitted', provider_order_id: 'K1',
      updated_at: new Date(1000).toISOString() }, error: null }) };
  mocks.createServiceClient.mockReturnValue({ schema: () => ({ from: () => query }) });
  const admission: LiveAdmission = { ownerId: intent.ownerId, credentialOwnerId: intent.ownerId, provider: 'kraken',
    authorizationStatus: 'approved', consentVersion: 'v1', subscriptionActive: true, legalAccepted: true,
    connectionState: 'verified_live', permissions: ['read', 'trade'],
    risk: { now: 1000, marketObservedAt: 1000, referencePrice: 50_000, killSwitch: 'clear', killSwitchObservedAt: 1000,
      tradingPermission: 'enabled', userEmergencyStop: false, withdrawalsEnabled: false, credentialProvider: 'kraken',
      quantityMultiplier: 1, positionSignedQuantity: 0.001, currentExposure: 50, dailyLoss: 0,
      openPositions: 1, observedSpreadBps: 1, estimatedSlippageBps: 1,
      limits: { maxOrderNotional: 100, maxExposure: 200, maxDailyLoss: 20, maxOpenPositions: 3, maxLeverage: 1,
        maxDataAgeMs: 5000, maxSpreadBps: 20, maxSlippageBps: 20 } },
    ledger: { prepare: vi.fn().mockResolvedValue({ inserted: true, record }), mark: vi.fn().mockResolvedValue(record) },
    adapter: { submit: vi.fn().mockResolvedValue(receipt), reconcile: vi.fn().mockResolvedValue(receipt),
      cancel: vi.fn().mockResolvedValue(receipt) }, close: vi.fn().mockResolvedValue(undefined) };
  mocks.loadServerLiveAdmission.mockResolvedValue(admission);
  return admission;
}

beforeEach(() => { vi.clearAllMocks(); });

describe('Kraken protective boundary without provider orders', () => {
  it.each([[49_000, 52_000], [49_000, 0], [0, 52_000], [0, 0]])(
    'never submits an opening order without qualified atomic protection (SL=%s TP=%s)', async (stopLoss, takeProfit) => {
      const createOrder = vi.fn();
      const adapter = new KrakenExecutionAdapter({ createOrder, fetchOrder: vi.fn(), cancelOrder: vi.fn() });
      await expect(adapter.submit({ ...intent, operation: 'open', side: 'buy', stopLoss, takeProfit }))
        .rejects.toThrow('KRAKEN_ATOMIC_PROTECTION_UNAVAILABLE');
      expect(createOrder).not.toHaveBeenCalled();
    });

  it.each(['market', 'limit'] as const)('uses a Kraken-compatible client id on a %s close', async type => {
    const createOrder = vi.fn().mockResolvedValue({ id: 'K1', status: 'open', filled: 0 });
    const adapter = new KrakenExecutionAdapter({ createOrder, fetchOrder: vi.fn(), cancelOrder: vi.fn() });
    await adapter.submit({ ...intent, type, ...(type === 'limit' ? { limitPrice: 50_001 } : {}) });
    const args = createOrder.mock.calls[0];
    expect(args.slice(0, 4)).toEqual(['BTC/USD', type, 'sell', 0.001]);
    expect(args[4]).toBe(type === 'limit' ? 50_001 : undefined);
    expect(args[5].clientOrderId).toMatch(/^[a-f0-9]{32}$/);
  });

  it('keeps the provider id deterministic and separates owners with the same durable input', async () => {
    const createOrder = vi.fn().mockResolvedValue({ id: 'K1', status: 'open', filled: 0 });
    const adapter = new KrakenExecutionAdapter({ createOrder, fetchOrder: vi.fn(), cancelOrder: vi.fn() });
    await adapter.submit(intent); await adapter.submit(intent);
    await adapter.submit({ ...intent, ownerId: 'owner-b', credentialOwnerId: 'owner-b' });
    const ids = createOrder.mock.calls.map(args => args[5].clientOrderId);
    expect(ids[0]).toBe(ids[1]); expect(ids[0]).not.toBe(ids[2]);
  });
});

describe('cancellation receipts share durable execution validation', () => {
  const base: ProviderReceipt = { providerOrderId: 'K1', clientOrderId: intent.idempotencyKey,
    status: 'canceled', observedAt: 1001 };

  it('neither cancellation nor replay applies an unrelated order receipt', async () => {
    const foreign: ProviderReceipt = { ...base, providerOrderId: 'another-order', filledQuantity: 0.001,
      averagePrice: 50_000, fees: 0.1, status: 'filled' };
    const admission = setup(foreign);
    expect(await cancelAuthorizedLiveIntent(intent.ownerId, 'durable-key', environment))
      .toMatchObject({ state: 'unknown', reason: 'PROVIDER_ORDER_MISMATCH' });
    expect(admission.ledger.mark).toHaveBeenCalledWith('durable-key', 'unknown');
    vi.mocked(admission.ledger.prepare).mockResolvedValue({ inserted: false, record });
    expect(await executeLiveIntent({ intent, risk: admission.risk, ledger: admission.ledger,
      adapter: admission.adapter, environment }))
      .toMatchObject({ state: 'unknown', reason: 'PROVIDER_ORDER_MISMATCH', replayed: true });
    expect(admission.adapter.submit).not.toHaveBeenCalled();
    expect(vi.mocked(admission.ledger.mark).mock.calls.every(args => args[2] === undefined)).toBe(true);
  });

  it.each([
    ['missing fill quantity', {}],
    ['non-finite fill', { filledQuantity: NaN }],
    ['overfill', { filledQuantity: 0.002, averagePrice: 50_000, fees: 0.1 }],
    ['partial fill without fees', { filledQuantity: 0.0004, averagePrice: 50_000 }],
    ['partial fill without price', { filledQuantity: 0.0004, fees: 0.1 }],
  ])('keeps %s uncertain in cancellation and submission', async (_label, change) => {
    const receipt = { ...base, ...change };
    const admission = setup(receipt);
    const canceled = await cancelAuthorizedLiveIntent(intent.ownerId, 'durable-key', environment);
    expect(canceled.state).toBe('unknown');
    expect(admission.ledger.mark).not.toHaveBeenCalledWith('durable-key', 'canceled', expect.anything());
    const submitted = await executeLiveIntent({ intent, risk: admission.risk, ledger: admission.ledger,
      adapter: admission.adapter, environment });
    expect(submitted.state).toBe('unknown');
  });

  it('confirms a complete fill which won the cancellation race', async () => {
    const receipt: ProviderReceipt = { ...base, status: 'filled', filledQuantity: 0.001, averagePrice: 50_000, fees: 0.1 };
    const admission = setup(receipt);
    expect(await cancelAuthorizedLiveIntent(intent.ownerId, 'durable-key', environment)).toMatchObject({ state: 'confirmed' });
    expect(admission.ledger.mark).toHaveBeenCalledWith('durable-key', 'confirmed', receipt);
    expect(admission.adapter.submit).not.toHaveBeenCalled();
  });

  it.each([0, 0.0004])('retains explicit fills on a confirmed cancellation (%s)', async filledQuantity => {
    const receipt = { ...base, filledQuantity, ...(filledQuantity ? { averagePrice: 50_000, fees: 0.1 } : {}) };
    const admission = setup(receipt);
    expect(await cancelAuthorizedLiveIntent(intent.ownerId, 'durable-key', environment)).toMatchObject({ state: 'canceled', receipt });
    expect(admission.ledger.mark).toHaveBeenCalledWith('durable-key', 'canceled', receipt);
  });

  it('journals an unknown outcome when the provider reread fails', async () => {
    const admission = setup(base);
    vi.mocked(admission.adapter.cancel!).mockRejectedValue(new Error('network unavailable'));
    expect(await cancelAuthorizedLiveIntent(intent.ownerId, 'durable-key', environment))
      .toMatchObject({ state: 'unknown', reason: 'CANCELLATION_OUTCOME_UNKNOWN' });
    expect(admission.ledger.mark).toHaveBeenCalledWith('durable-key', 'unknown');
    expect(admission.close).toHaveBeenCalledOnce();
  });
});
