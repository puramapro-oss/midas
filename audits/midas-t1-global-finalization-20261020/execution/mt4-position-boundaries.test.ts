import { afterEach, expect, it, vi } from 'vitest';
import { executeLiveIntent } from '../../../src/lib/live-execution/engine';
import { MetaApiExecutionAdapter } from '../../../src/lib/live-execution/adapters';
import { assertLiveRisk } from '../../../src/lib/live-execution/risk';
import type { LiveExecutionIntent, LiveExecutionRecord, RiskContext } from '../../../src/lib/live-execution/types';

afterEach(() => vi.restoreAllMocks());
const intent: LiveExecutionIntent = { idempotencyKey: 'synthetic-mt4-open-0001', ownerId: 'isolated-owner',
  credentialOwnerId: 'isolated-owner', provider: 'metaapi', symbol: 'ETHUSD', type: 'market', side: 'buy',
  quantity: 0.01, expectedPrice: 2400, stopLoss: 2390, takeProfit: 2420, operation: 'open' };
const risk: RiskContext = { now: 10000, marketObservedAt: 9999, referencePrice: 2400, killSwitch: 'clear', killSwitchObservedAt: 9999,
  tradingPermission: 'enabled', userEmergencyStop: false, withdrawalsEnabled: false, credentialProvider: 'metaapi',
  quantityMultiplier: 1, positionSignedQuantity: 0, currentExposure: 0, dailyLoss: 0, openPositions: 0,
  observedSpreadBps: 5, estimatedSlippageBps: 5, limits: { maxOrderNotional: 100, maxExposure: 500,
    maxDailyLoss: 25, maxOpenPositions: 3, maxLeverage: 1, maxDataAgeMs: 5000, maxSpreadBps: 25, maxSlippageBps: 20 } };
const environment = { LIVE_TRADING_ENABLED: 'true', MIDAS_D2_DECISION: 'LIVE_APPROVED', NIYAMA_LIVE_EXECUTION: 'APPROVED',
  LIVE_TRADING_APPROVAL_REF: 'fixture:simulation-only', MIDAS_VANTAGE_RISK_MAX_ORDER_NOTIONAL: '100',
  MIDAS_VANTAGE_RISK_MAX_EXPOSURE: '500', MIDAS_VANTAGE_RISK_MAX_DAILY_LOSS: '25', MIDAS_VANTAGE_RISK_MAX_OPEN_POSITIONS: '3',
  MIDAS_VANTAGE_RISK_MAX_LEVERAGE: '1', MIDAS_VANTAGE_RISK_MAX_DATA_AGE_MS: '5000', MIDAS_VANTAGE_RISK_MAX_SPREAD_BPS: '25',
  MIDAS_VANTAGE_RISK_MAX_SLIPPAGE_BPS: '20' };

it.each([0.01, -0.01])('blocks a second MT4 ticket while a position exists on the symbol (%s)', positionSignedQuantity => {
  expect(() => assertLiveRisk(intent, { ...risk, positionSignedQuantity, providerPositionId: 'existing-position',
    currentExposure: 24, openPositions: 1 })).toThrow('METAAPI_POSITION_ALREADY_EXISTS');
});

it('allows a first MT4 opening with the same financial ceilings', () => {
  expect(() => assertLiveRisk(intent, risk)).not.toThrow();
});

it('does not finalize a filled MetaApi opening without the position identity needed for an exact close', async () => {
  const network = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('NETWORK_FORBIDDEN'));
  const record: LiveExecutionRecord = { intent, state: 'prepared', updatedAt: risk.now };
  const mark = vi.fn(async (_key, state, receipt) => ({ ...record, state, receipt }));
  const adapter = new MetaApiExecutionAdapter({
    trade: vi.fn().mockResolvedValue({ orderId: 'only-order-id', stringCode: 'TRADE_RETCODE_DONE',
      filledVolume: 0.01, openPrice: 2400, commission: -0.02, time: 10001 }),
    readOrder: vi.fn().mockRejectedValue(new Error('synthetic reread unavailable')),
  });
  const result = await executeLiveIntent({ intent, risk, environment, adapter,
    ledger: { prepare: vi.fn().mockResolvedValue({ inserted: true, record }), mark } });
  expect(result.state).toBe('unknown');
  expect(mark).not.toHaveBeenCalledWith(expect.anything(), 'confirmed', expect.anything());
  expect(network).not.toHaveBeenCalled();
});

it('never substitutes a position identifier for an absent order identifier', async () => {
  const record: LiveExecutionRecord = { intent, state: 'prepared', updatedAt: risk.now };
  const mark = vi.fn(async (_key, state, receipt) => ({ ...record, state, receipt }));
  const readOrder = vi.fn().mockRejectedValue(new Error('must not query a position as an order'));
  const adapter = new MetaApiExecutionAdapter({ trade: vi.fn().mockResolvedValue({ positionId: 'position-only',
    stringCode: 'TRADE_RETCODE_DONE', filledVolume: 0.01, openPrice: 2400, commission: -0.02, time: 10001 }), readOrder });
  const result = await executeLiveIntent({ intent, risk, environment, adapter,
    ledger: { prepare: vi.fn().mockResolvedValue({ inserted: true, record }), mark } });
  expect(result.state).toBe('unknown');
  expect(readOrder).not.toHaveBeenCalled();
  expect(mark).not.toHaveBeenCalledWith(expect.anything(), 'confirmed', expect.anything());
});

it('does not finalize a close receipt for a different MetaApi position', async () => {
  const closeIntent: LiveExecutionIntent = { ...intent, idempotencyKey: 'synthetic-close-position-0001',
    operation: 'close', side: 'sell', closeMode: 'full', stopLoss: 0, takeProfit: 0, providerPositionId: 'owned-position' };
  const closeRisk = { ...risk, positionSignedQuantity: 0.01, providerPositionId: 'owned-position', currentExposure: 24, openPositions: 1 };
  const record: LiveExecutionRecord = { intent: closeIntent, state: 'prepared', updatedAt: risk.now };
  const mark = vi.fn(async (_key, state, receipt) => ({ ...record, state, receipt }));
  const adapter = new MetaApiExecutionAdapter({ trade: vi.fn().mockResolvedValue({ orderId: 'close-order',
    positionId: 'foreign-position', stringCode: 'TRADE_RETCODE_DONE', filledVolume: 0.01, openPrice: 2400,
    commission: -0.02, time: 10001 }), readOrder: vi.fn().mockRejectedValue(new Error('synthetic reread unavailable')) });
  const result = await executeLiveIntent({ intent: closeIntent, risk: closeRisk, environment, adapter,
    ledger: { prepare: vi.fn().mockResolvedValue({ inserted: true, record }), mark } });
  expect(result.state).toBe('unknown');
  expect(mark).not.toHaveBeenCalledWith(expect.anything(), 'confirmed', expect.anything());
});

it('recovers an ambiguous close receipt using the exact intended position without retaining untrusted costs', async () => {
  const closeIntent: LiveExecutionIntent = { ...intent, idempotencyKey: 'synthetic-close-recovery-0001',
    operation: 'close', side: 'sell', closeMode: 'full', stopLoss: 0, takeProfit: 0, providerPositionId: 'owned-position' };
  const closeRisk = { ...risk, positionSignedQuantity: 0.01, providerPositionId: 'owned-position', currentExposure: 24, openPositions: 1 };
  const record: LiveExecutionRecord = { intent: closeIntent, state: 'prepared', updatedAt: risk.now };
  const mark = vi.fn(async (_key, state, receipt) => ({ ...record, state, receipt }));
  const trade = vi.fn().mockResolvedValue({ orderId: 'close-order', positionId: 'foreign-position',
    stringCode: 'TRADE_RETCODE_DONE', filledVolume: 0.01, openPrice: 9000, commission: -5, time: 10001 });
  const readOrder = vi.fn().mockResolvedValue({ id: 'close-order', positionId: 'owned-position', state: 'ORDER_STATE_FILLED',
    filledVolume: 0.01, openPrice: 2400, commission: -0.02, time: 10002 });
  const result = await executeLiveIntent({ intent: closeIntent, risk: closeRisk, environment,
    adapter: new MetaApiExecutionAdapter({ trade, readOrder }),
    ledger: { prepare: vi.fn().mockResolvedValue({ inserted: true, record }), mark } });
  expect(result).toMatchObject({ state: 'confirmed', receipt: { providerOrderId: 'close-order',
    providerPositionId: 'owned-position', filledQuantity: 0.01, averagePrice: 2400, fees: 0.02 } });
  expect(trade).toHaveBeenCalledOnce();
  expect(readOrder).toHaveBeenCalledExactlyOnceWith('close-order');
});

it.each(['foreign-position', undefined])('does not trust close history with position %s while preserving the order ticket', async positionId => {
  const closeIntent: LiveExecutionIntent = { ...intent, operation: 'close', side: 'sell', closeMode: 'full',
    providerPositionId: 'owned-position', stopLoss: 0, takeProfit: 0 };
  const adapter = new MetaApiExecutionAdapter({ trade: vi.fn(), readOrder: vi.fn().mockResolvedValue({
    id: 'close-order', positionId, state: 'ORDER_STATE_FILLED', filledVolume: 0.01,
    openPrice: 2400, commission: -0.02, time: 10001,
  }) });
  const receipt = await adapter.reconcile({ intent: closeIntent, state: 'unknown', providerOrderId: 'close-order', updatedAt: 10000 });
  expect(receipt).toMatchObject({ providerOrderId: 'close-order', status: 'unknown' });
  expect(receipt.providerPositionId).toBeUndefined();
  expect(receipt.filledQuantity).toBeUndefined();
  expect(receipt.fees).toBeUndefined();
});
