import { describe, expect, it, vi } from 'vitest';
import { KrakenExecutionAdapter, MetaApiExecutionAdapter } from './adapters';
import { executeLiveIntent } from './engine';
import { provenCashOwnFunds } from './reference-capital-cash';
import { resolveProviderRiskLimits } from './risk-config';
import type { LiveExecutionIntent, LiveExecutionLedger, LiveExecutionRecord, RiskContext } from './types';

const intent: LiveExecutionIntent = { idempotencyKey: 'intent-00000001', ownerId: 'owner-a', credentialOwnerId: 'owner-a',
  provider: 'kraken', symbol: 'BTC/USD', side: 'buy', type: 'limit', quantity: 0.01, limitPrice: 50_000,
  stopLoss: 49_000, takeProfit: 52_000, expectedPrice: 50_000 };
const risk: RiskContext = { now: 10_000, marketObservedAt: 9_900, referencePrice: 50_000, killSwitch: 'clear', killSwitchObservedAt: 9_900,
  tradingPermission: 'enabled', userEmergencyStop: false, withdrawalsEnabled: false, credentialProvider: 'kraken', quantityMultiplier: 1,
  positionSignedQuantity: 0, currentExposure: 0,
  dailyLoss: 0, openPositions: 0, observedSpreadBps: 4, estimatedSlippageBps: 5,
  limits: { maxOrderNotional: 1_000, maxExposure: 2_000, maxDailyLoss: 200, maxOpenPositions: 3, maxLeverage: 1,
    maxDataAgeMs: 1_000, maxSpreadBps: 10, maxSlippageBps: 10 },
  ownFunds: provenCashOwnFunds(10_000, '100000000', '0'), siblingBooks: [] };
const allowed = { LIVE_TRADING_ENABLED: 'true', MIDAS_D2_DECISION: 'LIVE_APPROVED', NIYAMA_LIVE_EXECUTION: 'APPROVED',
  LIVE_TRADING_APPROVAL_REF: 'approval:test:0001', MIDAS_KRAKEN_RISK_MAX_ORDER_NOTIONAL: '1000',
  MIDAS_KRAKEN_RISK_MAX_EXPOSURE: '2000', MIDAS_KRAKEN_RISK_MAX_DAILY_LOSS: '200',
  MIDAS_KRAKEN_RISK_MAX_OPEN_POSITIONS: '3', MIDAS_KRAKEN_RISK_MAX_LEVERAGE: '1', MIDAS_KRAKEN_RISK_MAX_DATA_AGE_MS: '1000',
  MIDAS_KRAKEN_RISK_MAX_SPREAD_BPS: '10', MIDAS_KRAKEN_RISK_MAX_SLIPPAGE_BPS: '10' };

function ledger(existing?: LiveExecutionRecord): LiveExecutionLedger & { mark: ReturnType<typeof vi.fn> } {
  const record = existing ?? { intent, state: 'prepared' as const, updatedAt: risk.now };
  return { prepare: vi.fn().mockResolvedValue({ inserted: !existing, record }),
    mark: vi.fn(async (_key, state, receipt) => ({ ...record, state, receipt, providerOrderId: receipt?.providerOrderId })) };
}

describe('live execution fail-closed kernel', () => {
  async function expectIncompleteRiskRejected(unsafe: RiskContext, environment = allowed, order = intent) {
    const store = ledger(); const submit = vi.fn(); const reconcile = vi.fn();
    const result = await executeLiveIntent({ intent: order, risk: unsafe, ledger: store, adapter: { submit, reconcile }, environment });
    expect(result).toEqual({ state: 'rejected', replayed: false, reason: 'INVALID_RISK_INPUT' });
    expect(store.prepare).not.toHaveBeenCalled(); expect(store.mark).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled(); expect(reconcile).not.toHaveBeenCalled();
  }

  it.each(Object.keys(risk.limits).flatMap(field => [undefined, null, NaN, Infinity, -Infinity, -1, '1000', false, '']
    .map(value => ({ field, value }))))('rejects an invalid raw account limit: $field=$value', async ({ field, value }) => {
    const unsafe = { ...risk, limits: { ...risk.limits, [field]: value } } as unknown as RiskContext;
    if (value === undefined) delete (unsafe.limits as Partial<RiskContext['limits']>)[field as keyof RiskContext['limits']];
    await expectIncompleteRiskRejected(unsafe);
  });

  it('rejects an omitted notional limit even when the provider ceiling is lower', async () => {
    const unsafe = structuredClone(risk); delete (unsafe.limits as Partial<RiskContext['limits']>).maxOrderNotional;
    await expectIncompleteRiskRejected(unsafe, { ...allowed, MIDAS_KRAKEN_RISK_MAX_ORDER_NOTIONAL: '100' });
  });

  it('rejects stale observations when the freshness limit is omitted', async () => {
    const unsafe = structuredClone(risk); unsafe.marketObservedAt = unsafe.killSwitchObservedAt = 1;
    delete (unsafe.limits as Partial<RiskContext['limits']>).maxDataAgeMs;
    await expectIncompleteRiskRejected(unsafe);
  });

  it.each(['userEmergencyStop', 'withdrawalsEnabled'] as const)('rejects an omitted or invalid safety indicator: %s', async field => {
    const unsafe = structuredClone(risk); delete (unsafe as Partial<RiskContext>)[field];
    await expectIncompleteRiskRejected(unsafe);
    for (const value of [undefined, null, 0, '', 'false']) {
      await expectIncompleteRiskRejected({ ...risk, [field]: value } as unknown as RiskContext);
    }
  });

  it('rejects an incomplete contract even for a reducing close', async () => {
    const unsafe = structuredClone(risk); unsafe.positionSignedQuantity = -intent.quantity;
    delete (unsafe.limits as Partial<RiskContext['limits']>).maxDailyLoss;
    await expectIncompleteRiskRejected(unsafe, allowed, { ...intent, operation: 'close', stopLoss: 0, takeProfit: 0 });
  });

  it('blocks before ledger and provider while live execution is disabled', async () => {
    const store = ledger(); const submit = vi.fn();
    const result = await executeLiveIntent({ intent, risk, ledger: store, adapter: { submit, reconcile: vi.fn() },
      environment: { ...allowed, LIVE_TRADING_ENABLED: 'false' } });
    expect(result).toEqual({ state: 'rejected', replayed: false, reason: 'LIVE_TRADING_DISABLED' });
    expect(store.prepare).not.toHaveBeenCalled(); expect(submit).not.toHaveBeenCalled();
  });

  it('blocks before ledger when provider risk ceilings are not configured', async () => {
    const store = ledger(); const submit = vi.fn();
    const result = await executeLiveIntent({ intent, risk, ledger: store, adapter: { submit, reconcile: vi.fn() },
      environment: { LIVE_TRADING_ENABLED: 'true', MIDAS_D2_DECISION: 'LIVE_APPROVED',
        NIYAMA_LIVE_EXECUTION: 'APPROVED', LIVE_TRADING_APPROVAL_REF: 'approval:test:0001' } });
    expect(result.reason).toBe('RISK_LIMITS_NOT_CONFIGURED');
    expect(store.prepare).not.toHaveBeenCalled(); expect(submit).not.toHaveBeenCalled();
  });

  it('applies the stricter provider ceiling over an account limit', async () => {
    const submit = vi.fn();
    const result = await executeLiveIntent({ intent, risk: { ...risk, limits: { ...risk.limits, maxOrderNotional: 10_000 } },
      ledger: ledger(), adapter: { submit, reconcile: vi.fn() },
      environment: { ...allowed, MIDAS_KRAKEN_RISK_MAX_ORDER_NOTIONAL: '100' } });
    expect(result.reason).toBe('MAX_ORDER_NOTIONAL_EXCEEDED'); expect(submit).not.toHaveBeenCalled();
  });

  it('converts MetaApi lots with the live contract size before enforcing notional', async () => {
    const submit = vi.fn();
    const metaIntent: LiveExecutionIntent = { ...intent, provider: 'metaapi', symbol: 'EUR/USD', quantity: 0.01,
      expectedPrice: 1.12, limitPrice: 1.12, stopLoss: 1.11, takeProfit: 1.14 };
    const metaRisk: RiskContext = { ...risk, referencePrice: 1.12, credentialProvider: 'metaapi', quantityMultiplier: 100_000,
      limits: { ...risk.limits, maxOrderNotional: 100 } };
    const environment = Object.fromEntries(Object.entries(allowed).map(([name, value]) =>
      [name.replace('MIDAS_KRAKEN_RISK_', 'MIDAS_VANTAGE_RISK_'), value]));
    const result = await executeLiveIntent({ intent: metaIntent, risk: metaRisk, ledger: ledger(),
      adapter: { submit, reconcile: vi.fn() }, environment });
    expect(result.reason).toBe('MAX_ORDER_NOTIONAL_EXCEEDED');
    expect(submit).not.toHaveBeenCalled();
  });

  it.each([
    [{ ...risk, killSwitch: 'unavailable' as const }, 'KILL_SWITCH_NOT_CLEAR'],
    [{ ...risk, tradingPermission: 'unknown' as const }, 'TRADING_PERMISSION_NOT_CONFIRMED'],
    [{ ...risk, userEmergencyStop: true }, 'USER_EMERGENCY_STOP_ACTIVE'],
    [{ ...risk, withdrawalsEnabled: true }, 'WITHDRAWAL_PERMISSION_FORBIDDEN'],
    [{ ...risk, marketObservedAt: 1 }, 'MARKET_DATA_STALE'],
    [{ ...risk, currentExposure: 1_900 }, 'MAX_EXPOSURE_EXCEEDED'],
    [{ ...risk, observedSpreadBps: 11 }, 'MAX_SPREAD_EXCEEDED'],
    [{ ...risk, estimatedSlippageBps: 11 }, 'MAX_SLIPPAGE_EXCEEDED'],
    [{ ...risk, credentialProvider: 'metaapi' as const }, 'CREDENTIAL_PROVIDER_MISMATCH'],
  ])('rejects unsafe risk state without provider call', async (unsafe, reason) => {
    const submit = vi.fn();
    const result = await executeLiveIntent({ intent, risk: unsafe, ledger: ledger(), adapter: { submit, reconcile: vi.fn() }, environment: allowed });
    expect(result.reason).toBe(reason); expect(submit).not.toHaveBeenCalled();
  });

  it('rejects leverage above the account and provider ceiling before provider access', async () => {
    const submit = vi.fn();
    const result = await executeLiveIntent({ intent: { ...intent, leverage: 2 }, risk, ledger: ledger(),
      adapter: { submit, reconcile: vi.fn() }, environment: allowed });
    expect(result.reason).toBe('MAX_LEVERAGE_EXCEEDED'); expect(submit).not.toHaveBeenCalled();
  });

  it.each([
    [{ positionSignedQuantity: 0 }, 'POSITION_NOT_FOUND'],
    [{ positionSignedQuantity: 0.01 }, 'CLOSE_SIDE_NOT_REDUCING'],
    [{ positionSignedQuantity: -0.005 }, 'CLOSE_QUANTITY_EXCEEDS_POSITION'],
  ])('rejects a non-reducing close before provider access', async (change, reason) => {
    const closeIntent = { ...intent, operation: 'close' as const, stopLoss: 0, takeProfit: 0 };
    const submit = vi.fn();
    const result = await executeLiveIntent({ intent: closeIntent, risk: { ...risk, ...change },
      ledger: ledger(), adapter: { submit, reconcile: vi.fn() }, environment: allowed });
    expect(result.reason).toBe(reason); expect(submit).not.toHaveBeenCalled();
  });

  it('permits a verified risk-reducing close even when opening exposure and loss ceilings are reached', async () => {
    const closeIntent = { ...intent, operation: 'close' as const, stopLoss: 0, takeProfit: 0 };
    const submit = vi.fn().mockResolvedValue({ providerOrderId: 'K-close', clientOrderId: intent.idempotencyKey,
      status: 'filled', filledQuantity: 0.01, averagePrice: 50_000, fees: 1, observedAt: 10_001 });
    const result = await executeLiveIntent({ intent: closeIntent,
      risk: { ...risk, positionSignedQuantity: -0.01, currentExposure: 9_999, dailyLoss: 9_999, openPositions: 9,
        limits: { ...risk.limits, maxDailyLoss: 0, maxExposure: 0, maxOpenPositions: 0 } },
      ledger: ledger(), adapter: { submit, reconcile: vi.fn() }, environment: allowed });
    expect(result.state).toBe('confirmed'); expect(submit).toHaveBeenCalledOnce();
  });

  it('never resubmits a duplicate uncertain intent and reconciles it instead', async () => {
    const existing: LiveExecutionRecord = { intent, state: 'unknown', providerOrderId: 'K-1', updatedAt: 10_000 };
    const submit = vi.fn(); const reconcile = vi.fn().mockResolvedValue({ providerOrderId: 'K-1', clientOrderId: intent.idempotencyKey,
      status: 'filled', filledQuantity: 0.01, averagePrice: 50_000, fees: 1, observedAt: 10_001 });
    const result = await executeLiveIntent({ intent, risk, ledger: ledger(existing), adapter: { submit, reconcile }, environment: allowed });
    expect(result.state).toBe('confirmed'); expect(result.replayed).toBe(true);
    expect(submit).not.toHaveBeenCalled(); expect(reconcile).toHaveBeenCalledOnce();
  });

  it('namespaces durable idempotency by owner and provider', async () => {
    const store = ledger();
    await executeLiveIntent({ intent, risk, ledger: store, adapter: {
      submit: vi.fn().mockResolvedValue({ providerOrderId: 'K-1', clientOrderId: intent.idempotencyKey,
        status: 'filled', filledQuantity: 0.01, averagePrice: 50_000, fees: 1, observedAt: 10_001 }),
      reconcile: vi.fn(),
    }, environment: allowed });
    expect(store.prepare).toHaveBeenCalledWith('owner-a:kraken:intent-00000001', intent);
    expect(store.mark).toHaveBeenCalledWith('owner-a:kraken:intent-00000001', 'confirmed', expect.any(Object));
  });

  it('recovers an uncertain submission on a later call without resubmitting', async () => {
    const existing: LiveExecutionRecord = { intent, state: 'unknown', providerOrderId: 'K-1', updatedAt: 10_000 };
    const submit = vi.fn();
    const reconcile = vi.fn().mockRejectedValueOnce(new Error('network down')).mockResolvedValueOnce({
      providerOrderId: 'K-1', clientOrderId: intent.idempotencyKey, status: 'filled', filledQuantity: 0.01,
      averagePrice: 50_000, fees: 1, observedAt: 10_002,
    });
    const first = await executeLiveIntent({ intent, risk, ledger: ledger(existing), adapter: { submit, reconcile }, environment: allowed });
    const second = await executeLiveIntent({ intent, risk, ledger: ledger(existing), adapter: { submit, reconcile }, environment: allowed });
    expect(first.state).toBe('unknown'); expect(second.state).toBe('confirmed');
    expect(submit).not.toHaveBeenCalled(); expect(reconcile).toHaveBeenCalledTimes(2);
  });

  it('keeps an incomplete HTTP-success receipt unknown after failed reread', async () => {
    const store = ledger();
    const result = await executeLiveIntent({ intent, risk, ledger: store, adapter: {
      submit: vi.fn().mockResolvedValue({ clientOrderId: intent.idempotencyKey, status: 'unknown', observedAt: 10_001 }),
      reconcile: vi.fn().mockRejectedValue(new Error('timeout')),
    }, environment: allowed });
    expect(result).toEqual({ state: 'unknown', replayed: true, reason: 'RECONCILIATION_UNAVAILABLE' });
    expect(store.mark).toHaveBeenCalledWith('owner-a:kraken:intent-00000001', 'unknown');
  });

  it('fails closed when the durable ledger is unavailable', async () => {
    const submit = vi.fn(); const store = ledger();
    store.prepare = vi.fn().mockRejectedValue(new Error('redis unavailable'));
    const result = await executeLiveIntent({ intent, risk, ledger: store, adapter: { submit, reconcile: vi.fn() }, environment: allowed });
    expect(result.reason).toBe('DURABLE_LEDGER_UNAVAILABLE'); expect(submit).not.toHaveBeenCalled();
  });
});

describe('provider-specific risk configuration', () => {
  const configured = (prefix: string) => ({
    [`${prefix}MAX_ORDER_NOTIONAL`]: '100', [`${prefix}MAX_EXPOSURE`]: '300',
    [`${prefix}MAX_DAILY_LOSS`]: '25', [`${prefix}MAX_OPEN_POSITIONS`]: '2',
    [`${prefix}MAX_LEVERAGE`]: '1',
    [`${prefix}MAX_DATA_AGE_MS`]: '5000', [`${prefix}MAX_SPREAD_BPS`]: '8',
    [`${prefix}MAX_SLIPPAGE_BPS`]: '10',
  });

  it('keeps Kraken and Vantage limits separate without implicit defaults', () => {
    const environment = { ...configured('MIDAS_KRAKEN_RISK_'), ...configured('MIDAS_VANTAGE_RISK_'),
      MIDAS_VANTAGE_RISK_MAX_ORDER_NOTIONAL: '50' };
    const kraken = resolveProviderRiskLimits('kraken', environment);
    const vantage = resolveProviderRiskLimits('metaapi', environment);
    expect(kraken.configured && kraken.limits.maxOrderNotional).toBe(100);
    expect(vantage.configured && vantage.limits.maxOrderNotional).toBe(50);
  });

  it('fails closed when any provider limit is absent or invalid', () => {
    const result = resolveProviderRiskLimits('kraken', { ...configured('MIDAS_KRAKEN_RISK_'),
      MIDAS_KRAKEN_RISK_MAX_OPEN_POSITIONS: '1.5', MIDAS_KRAKEN_RISK_MAX_SPREAD_BPS: '' });
    expect(result).toEqual({ configured: false, missingOrInvalid: [
      'MIDAS_KRAKEN_RISK_MAX_OPEN_POSITIONS', 'MIDAS_KRAKEN_RISK_MAX_SPREAD_BPS',
    ] });
  });
});

describe('provider execution adapters with injected transports', () => {
  it('refuses an unprotected Kraken open before a provider mutation', async () => {
    const createOrder = vi.fn();
    const adapter = new KrakenExecutionAdapter({ createOrder, fetchOrder: vi.fn(), cancelOrder: vi.fn() });
    await expect(adapter.submit(intent)).rejects.toThrow('KRAKEN_ATOMIC_PROTECTION_UNAVAILABLE');
    expect(createOrder).not.toHaveBeenCalled();
  });

  it('maps a risk-reducing Kraken close with only the idempotency identifier', async () => {
    const createOrder = vi.fn().mockResolvedValue({ id: 'K-1', status: 'closed',
      filled: 0.01, average: 50_000, fee: { cost: 1, currency: 'USD' }, timestamp: 10_001 });
    const adapter = new KrakenExecutionAdapter({ createOrder, fetchOrder: vi.fn(), cancelOrder: vi.fn() });
    const receipt = await adapter.submit({ ...intent, operation: 'close', stopLoss: 0, takeProfit: 0 });
    expect(createOrder).toHaveBeenCalledWith('BTC/USD', 'limit', 'buy', 0.01, 50_000,
      { clientOrderId: expect.stringMatching(/^[a-f0-9]{32}$/), oflags: 'fciq' });
    expect(receipt).toMatchObject({ providerOrderId: 'K-1', status: 'filled', filledQuantity: 0.01 });
  });

  it('maps an open Kraken order with a cumulative fill as partially filled', async () => {
    const adapter = new KrakenExecutionAdapter({ createOrder: vi.fn(),
      fetchOrder: vi.fn().mockResolvedValue({ id: 'K-1', status: 'open',
        filled: 0.004, average: 50_000, fee: { cost: 0.4, currency: 'USD' }, timestamp: 10_001 }), cancelOrder: vi.fn() });
    const receipt = await adapter.reconcile({ intent, state: 'submitted', providerOrderId: 'K-1', updatedAt: 10_000 });
    expect(receipt).toMatchObject({ status: 'partially_filled', filledQuantity: 0.004 });
  });

  it('does not confirm a provider filled status with a short cumulative quantity', async () => {
    const store = ledger();
    const result = await executeLiveIntent({ intent, risk, ledger: store, adapter: {
      submit: vi.fn().mockResolvedValue({ providerOrderId: 'K-1', clientOrderId: intent.idempotencyKey,
        status: 'filled', filledQuantity: 0.004, averagePrice: 50_000, fees: 0.4, observedAt: 10_001 }),
      reconcile: vi.fn().mockResolvedValue({ providerOrderId: 'K-1', clientOrderId: intent.idempotencyKey,
        status: 'filled', filledQuantity: 0.004, averagePrice: 50_000, fees: 0.4, observedAt: 10_002 }),
    }, environment: allowed });
    expect(result.state).toBe('unknown');
    expect(result.reason).toBe('INVALID_PROVIDER_FILL');
    expect(store.mark).not.toHaveBeenCalledWith(expect.any(String), 'confirmed', expect.any(Object));
    expect(store.mark).toHaveBeenCalledWith('owner-a:kraken:intent-00000001', 'unknown', expect.any(Object));
  });

  it('maps MetaApi protections and preserves unknown incomplete results', async () => {
    const trade = vi.fn().mockResolvedValue({ stringCode: 'TRADE_RETCODE_PLACED', orderId: 'M-1' });
    const adapter = new MetaApiExecutionAdapter({ trade, readOrder: vi.fn() });
    const receipt = await adapter.submit({ ...intent, provider: 'metaapi', symbol: 'EUR/USD' });
    expect(trade).toHaveBeenCalledWith(expect.objectContaining({ actionType: 'ORDER_TYPE_BUY_LIMIT', symbol: 'EURUSD',
      stopLoss: 49_000, takeProfit: 52_000, comment: intent.idempotencyKey }));
    expect(receipt).toMatchObject({ providerOrderId: 'M-1', status: 'open' });
  });

  it('keeps MetaApi order and position identifiers distinct', async () => {
    const adapter = new MetaApiExecutionAdapter({ trade: vi.fn(), readOrder: vi.fn().mockResolvedValue({
      orderId: 'M-order', positionId: 'M-position', stringCode: 'TRADE_RETCODE_DONE', filledVolume: 0.01,
      openPrice: 1.12, commission: -0.2,
    }) });
    await expect(adapter.reconcile({ intent: { ...intent, provider: 'metaapi' }, state: 'submitted',
      providerOrderId: 'M-order', updatedAt: 10_000 })).resolves.toMatchObject({
      providerOrderId: 'M-order', providerPositionId: 'M-position', status: 'filled',
    });
  });

  it('cancels Kraken and MetaApi orders only by their reconciled provider id', async () => {
    const record: LiveExecutionRecord = { intent, state: 'submitted', providerOrderId: 'K-1', updatedAt: 10_001 };
    const cancelOrder = vi.fn().mockResolvedValue({ id: 'K-1', status: 'canceled', timestamp: 10_002 });
    const kraken = new KrakenExecutionAdapter({ createOrder: vi.fn(),
      fetchOrder: vi.fn().mockResolvedValue({ id: 'K-1', status: 'canceled', filled: 0, timestamp: 10_002 }), cancelOrder });
    expect(await kraken.cancel(record)).toMatchObject({ providerOrderId: 'K-1', status: 'canceled' });
    expect(cancelOrder).toHaveBeenCalledWith('K-1', 'BTC/USD');

    const trade = vi.fn().mockResolvedValue({ orderId: 'M-1', stringCode: 'TRADE_RETCODE_DONE' });
    const metaApi = new MetaApiExecutionAdapter({ trade, readOrder: vi.fn().mockResolvedValue({
      id: 'M-1', state: 'ORDER_STATE_CANCELED', filledVolume: 0,
    }) });
    const metaRecord = { ...record, intent: { ...intent, provider: 'metaapi' as const }, providerOrderId: 'M-1' };
    expect(await metaApi.cancel(metaRecord)).toMatchObject({ providerOrderId: 'M-1', status: 'canceled' });
    expect(trade).toHaveBeenCalledWith({ actionType: 'ORDER_CANCEL', orderId: 'M-1', comment: intent.idempotencyKey });
  });

  it('uses MetaApi native full and partial position close commands', async () => {
    const trade = vi.fn().mockResolvedValue({ orderId: 'M-close', positionId: 'P-1', stringCode: 'TRADE_RETCODE_DONE' });
    const adapter = new MetaApiExecutionAdapter({ trade, readOrder: vi.fn() });
    await adapter.submit({ ...intent, provider: 'metaapi', operation: 'close', closeMode: 'full', providerPositionId: 'P-1' });
    expect(trade).toHaveBeenLastCalledWith({ actionType: 'POSITION_CLOSE_ID', positionId: 'P-1', comment: intent.idempotencyKey });
    await adapter.submit({ ...intent, provider: 'metaapi', operation: 'close', closeMode: 'partial', providerPositionId: 'P-1' });
    expect(trade).toHaveBeenLastCalledWith({ actionType: 'POSITION_PARTIAL', positionId: 'P-1', volume: intent.quantity,
      comment: intent.idempotencyKey });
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
