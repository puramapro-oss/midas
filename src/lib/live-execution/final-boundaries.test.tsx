import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { KrakenExecutionAdapter } from './adapters';
import { assertLiveRisk } from './risk';
import type { LiveExecutionIntent, RiskContext } from './types';

const intent: LiveExecutionIntent = { ownerId: 'owner', credentialOwnerId: 'owner', provider: 'kraken',
  idempotencyKey: 'synthetic-close-001', symbol: 'BTC/USD', side: 'sell', type: 'market', quantity: 0.001,
  expectedPrice: 50_000, stopLoss: 0, takeProfit: 0, operation: 'close' };
const risk: RiskContext = { now: 10_000, marketObservedAt: 9999, referencePrice: 50_000, killSwitch: 'clear', killSwitchObservedAt: 9999,
  tradingPermission: 'enabled', withdrawalsEnabled: false, userEmergencyStop: false, credentialProvider: 'kraken',
  quantityMultiplier: 1, positionSignedQuantity: 0.001, currentExposure: 50, dailyLoss: 0, openPositions: 1,
  observedSpreadBps: 1, estimatedSlippageBps: 1, limits: { maxOrderNotional: 100, maxExposure: 200,
    maxDailyLoss: 20, maxOpenPositions: 3, maxLeverage: 1, maxDataAgeMs: 5000, maxSpreadBps: 20, maxSlippageBps: 20 } };

describe('risk inputs cannot bypass freshness or position limits', () => {
  it.each(['now', 'marketObservedAt', 'killSwitchObservedAt', 'openPositions'] as const)('rejects non-finite %s', field => {
    expect(() => assertLiveRisk(intent, { ...risk, [field]: NaN })).toThrow();
  });
  it.each([{ marketObservedAt: 20000 }, { killSwitchObservedAt: 20000 }, { openPositions: -1 },
    { openPositions: 0.5 }, { quantityMultiplier: 0 }])('rejects inconsistent snapshot %j', change => {
    expect(() => assertLiveRisk(intent, { ...risk, ...change })).toThrow();
  });
  it('bounds a limit opening by its possible execution price, not a lower expected price', () => {
    expect(() => assertLiveRisk({ ...intent, operation: 'open', side: 'buy', type: 'limit',
      quantity: 0.002, expectedPrice: 50_000, limitPrice: 60_000, stopLoss: 40_000, takeProfit: 70_000 }, risk))
      .toThrow('MAX_ORDER_NOTIONAL_EXCEEDED');
  });
  it('continues to accept an ordinary reducing close under valid controls', () => {
    expect(() => assertLiveRisk(intent, risk)).not.toThrow();
  });
});

describe('Kraken receipt identity on reconcile and cancel', () => {
  it.each([{ clientOrderId: 'foreign-client-0001' }, { symbol: 'ETH/USD' }])('rejects contradictory receipt %j', async change => {
    const raw = { id: 'K1', status: 'canceled', filled: 0, ...change };
    const transport = { createOrder: vi.fn().mockResolvedValue(raw), fetchOrder: vi.fn().mockResolvedValue(raw),
      cancelOrder: vi.fn().mockResolvedValue({}) };
    const adapter = new KrakenExecutionAdapter(transport);
    const record = { intent, state: 'submitted' as const, providerOrderId: 'K1', updatedAt: 10_000 };
    await expect(adapter.reconcile(record)).rejects.toThrow('KRAKEN_RECEIPT_IDENTITY_MISMATCH');
    await expect(adapter.cancel(record)).rejects.toThrow('KRAKEN_RECEIPT_IDENTITY_MISMATCH');
  });
  it('checks the provider client id while retaining the durable application id in the receipt', async () => {
    const clientOrderId = createHash('sha256').update(JSON.stringify([intent.ownerId, intent.provider, intent.idempotencyKey]))
      .digest('hex').slice(0, 32);
    const adapter = new KrakenExecutionAdapter({ fetchOrder: vi.fn().mockResolvedValue({ id: 'K1', status: 'open',
      filled: 0, clientOrderId, symbol: intent.symbol }), cancelOrder: vi.fn() });
    const record = { intent, state: 'submitted' as const, providerOrderId: 'K1', updatedAt: 10_000 };
    expect((await adapter.reconcile(record)).clientOrderId).toBe(intent.idempotencyKey);
  });
});
