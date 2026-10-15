import { describe, expect, it, vi } from 'vitest';
import { KrakenExecutionAdapter, MetaApiExecutionAdapter } from './adapters';
import { executeLiveIntent } from './engine';
import type { LiveExecutionIntent, LiveExecutionLedger, LiveExecutionRecord, RiskContext } from './types';

const intent: LiveExecutionIntent = { idempotencyKey: 'intent-00000001', ownerId: 'owner-a', credentialOwnerId: 'owner-a',
  provider: 'kraken', symbol: 'BTC/USD', side: 'buy', type: 'limit', quantity: 0.01, limitPrice: 50_000,
  stopLoss: 49_000, takeProfit: 52_000, expectedPrice: 50_000 };
const risk: RiskContext = { now: 10_000, marketObservedAt: 9_900, killSwitch: 'clear', killSwitchObservedAt: 9_900,
  tradingPermission: 'enabled', withdrawalsEnabled: false, currentExposure: 0, dailyLoss: 0, openPositions: 0,
  limits: { maxOrderNotional: 1_000, maxExposure: 2_000, maxDailyLoss: 200, maxOpenPositions: 3, maxDataAgeMs: 1_000 } };
const allowed = { LIVE_TRADING_ENABLED: 'true', MIDAS_D2_DECISION: 'LIVE_APPROVED', NIYAMA_LIVE_EXECUTION: 'APPROVED',
  LIVE_TRADING_APPROVAL_REF: 'approval:test:0001' };

function ledger(existing?: LiveExecutionRecord): LiveExecutionLedger & { mark: ReturnType<typeof vi.fn> } {
  const record = existing ?? { intent, state: 'prepared' as const, updatedAt: risk.now };
  return { prepare: vi.fn().mockResolvedValue({ inserted: !existing, record }),
    mark: vi.fn(async (_key, state, receipt) => ({ ...record, state, receipt, providerOrderId: receipt?.providerOrderId })) };
}

describe('live execution fail-closed kernel', () => {
  it('blocks before ledger and provider while live execution is disabled', async () => {
    const store = ledger(); const submit = vi.fn();
    const result = await executeLiveIntent({ intent, risk, ledger: store, adapter: { submit, reconcile: vi.fn() },
      environment: { ...allowed, LIVE_TRADING_ENABLED: 'false' } });
    expect(result).toEqual({ state: 'rejected', replayed: false, reason: 'LIVE_TRADING_DISABLED' });
    expect(store.prepare).not.toHaveBeenCalled(); expect(submit).not.toHaveBeenCalled();
  });

  it.each([
    [{ ...risk, killSwitch: 'unavailable' as const }, 'KILL_SWITCH_NOT_CLEAR'],
    [{ ...risk, tradingPermission: 'unknown' as const }, 'TRADING_PERMISSION_NOT_CONFIRMED'],
    [{ ...risk, withdrawalsEnabled: true }, 'WITHDRAWAL_PERMISSION_FORBIDDEN'],
    [{ ...risk, marketObservedAt: 1 }, 'MARKET_DATA_STALE'],
    [{ ...risk, currentExposure: 1_900 }, 'MAX_EXPOSURE_EXCEEDED'],
  ])('rejects unsafe risk state without provider call', async (unsafe, reason) => {
    const submit = vi.fn();
    const result = await executeLiveIntent({ intent, risk: unsafe, ledger: ledger(), adapter: { submit, reconcile: vi.fn() }, environment: allowed });
    expect(result.reason).toBe(reason); expect(submit).not.toHaveBeenCalled();
  });

  it('never resubmits a duplicate uncertain intent and reconciles it instead', async () => {
    const existing: LiveExecutionRecord = { intent, state: 'unknown', providerOrderId: 'K-1', updatedAt: 10_000 };
    const submit = vi.fn(); const reconcile = vi.fn().mockResolvedValue({ providerOrderId: 'K-1', clientOrderId: intent.idempotencyKey,
      status: 'filled', filledQuantity: 0.01, averagePrice: 50_000, fees: 1, observedAt: 10_001 });
    const result = await executeLiveIntent({ intent, risk, ledger: ledger(existing), adapter: { submit, reconcile }, environment: allowed });
    expect(result.state).toBe('confirmed'); expect(result.replayed).toBe(true);
    expect(submit).not.toHaveBeenCalled(); expect(reconcile).toHaveBeenCalledOnce();
  });

  it('keeps an incomplete HTTP-success receipt unknown after failed reread', async () => {
    const store = ledger();
    const result = await executeLiveIntent({ intent, risk, ledger: store, adapter: {
      submit: vi.fn().mockResolvedValue({ clientOrderId: intent.idempotencyKey, status: 'unknown', observedAt: 10_001 }),
      reconcile: vi.fn().mockRejectedValue(new Error('timeout')),
    }, environment: allowed });
    expect(result).toEqual({ state: 'unknown', replayed: true, reason: 'RECONCILIATION_UNAVAILABLE' });
    expect(store.mark).toHaveBeenCalledWith(intent.idempotencyKey, 'unknown');
  });

  it('fails closed when the durable ledger is unavailable', async () => {
    const submit = vi.fn(); const store = ledger();
    store.prepare = vi.fn().mockRejectedValue(new Error('redis unavailable'));
    const result = await executeLiveIntent({ intent, risk, ledger: store, adapter: { submit, reconcile: vi.fn() }, environment: allowed });
    expect(result.reason).toBe('DURABLE_LEDGER_UNAVAILABLE'); expect(submit).not.toHaveBeenCalled();
  });
});

describe('provider execution adapters with injected transports', () => {
  it('maps Kraken idempotency and confirms only a complete fill', async () => {
    const createOrder = vi.fn().mockResolvedValue({ id: 'K-1', clientOrderId: intent.idempotencyKey, status: 'closed',
      filled: 0.01, average: 50_000, fee: { cost: 1 }, timestamp: 10_001 });
    const adapter = new KrakenExecutionAdapter({ createOrder, fetchOrder: vi.fn(), cancelOrder: vi.fn() });
    const receipt = await adapter.submit(intent);
    expect(createOrder).toHaveBeenCalledWith('BTC/USD', 'limit', 'buy', 0.01, 50_000, { clientOrderId: intent.idempotencyKey });
    expect(receipt).toMatchObject({ providerOrderId: 'K-1', status: 'filled', filledQuantity: 0.01 });
  });

  it('maps MetaApi protections and preserves unknown incomplete results', async () => {
    const trade = vi.fn().mockResolvedValue({ stringCode: 'TRADE_RETCODE_PLACED', orderId: 'M-1' });
    const adapter = new MetaApiExecutionAdapter({ trade, readOrder: vi.fn() });
    const receipt = await adapter.submit({ ...intent, provider: 'metaapi', symbol: 'EUR/USD' });
    expect(trade).toHaveBeenCalledWith(expect.objectContaining({ actionType: 'ORDER_TYPE_BUY_LIMIT', symbol: 'EURUSD',
      stopLoss: 49_000, takeProfit: 52_000, comment: intent.idempotencyKey }));
    expect(receipt).toMatchObject({ providerOrderId: 'M-1', status: 'open' });
  });

  it('cancels Kraken and MetaApi orders only by their reconciled provider id', async () => {
    const record: LiveExecutionRecord = { intent, state: 'submitted', providerOrderId: 'K-1', updatedAt: 10_001 };
    const cancelOrder = vi.fn().mockResolvedValue({ id: 'K-1', status: 'canceled', timestamp: 10_002 });
    const kraken = new KrakenExecutionAdapter({ createOrder: vi.fn(), fetchOrder: vi.fn(), cancelOrder });
    expect(await kraken.cancel(record)).toMatchObject({ providerOrderId: 'K-1', status: 'canceled' });
    expect(cancelOrder).toHaveBeenCalledWith('K-1', 'BTC/USD');

    const trade = vi.fn().mockResolvedValue({ orderId: 'M-1', stringCode: 'TRADE_RETCODE_DONE' });
    const metaApi = new MetaApiExecutionAdapter({ trade, readOrder: vi.fn() });
    const metaRecord = { ...record, intent: { ...intent, provider: 'metaapi' as const }, providerOrderId: 'M-1' };
    expect(await metaApi.cancel(metaRecord)).toMatchObject({ providerOrderId: 'M-1', status: 'canceled' });
    expect(trade).toHaveBeenCalledWith({ actionType: 'ORDER_CANCEL', orderId: 'M-1', comment: intent.idempotencyKey });
  });

  it('refuses cancellation without a provider order id', async () => {
    const record: LiveExecutionRecord = { intent, state: 'unknown', updatedAt: 10_001 };
    const kraken = new KrakenExecutionAdapter({ createOrder: vi.fn(), fetchOrder: vi.fn(), cancelOrder: vi.fn() });
    const metaApi = new MetaApiExecutionAdapter({ trade: vi.fn(), readOrder: vi.fn() });
    await expect(kraken.cancel(record)).rejects.toThrow('KRAKEN_ORDER_ID_UNKNOWN');
    await expect(metaApi.cancel({ ...record, intent: { ...intent, provider: 'metaapi' } }))
      .rejects.toThrow('METAAPI_ORDER_ID_UNKNOWN');
  });
});
