import { describe, expect, it, vi } from 'vitest';
import { KrakenExecutionAdapter } from './adapters';
import { persistObservation } from './engine';
import type { LiveExecutionLedger, LiveExecutionRecord, ProviderReceipt } from './types';

const receipt: ProviderReceipt = { providerOrderId: 'owned-order', clientOrderId: 'fixture-client-001',
  status: 'partially_filled', filledQuantity: 0.004, averagePrice: 50_000, fees: 0.4, observedAt: 1000 };
const record: LiveExecutionRecord = { intent: { ownerId: 'owner-a', credentialOwnerId: 'owner-a',
  provider: 'kraken', symbol: 'BTC/USD', side: 'sell', type: 'limit', quantity: 0.01,
  limitPrice: 51_000, expectedPrice: 51_000, stopLoss: 0, takeProfit: 0,
  operation: 'close', idempotencyKey: receipt.clientOrderId },
  state: 'submitted', providerOrderId: receipt.providerOrderId, receipt, updatedAt: 1000 };

describe('durable provider receipt integrity', () => {
  it.each(['BTC', undefined])('does not account a fee in an incompatible or unknown currency (%s)', async currency => {
    const adapter = new KrakenExecutionAdapter({ createOrder: vi.fn(), cancelOrder: vi.fn(),
      fetchOrder: vi.fn().mockResolvedValue({ id: 'owned-order', status: 'open', filled: 0.004,
        average: 50_000, fee: { cost: 0.00001, currency } }) });
    const observed = await adapter.reconcile(record);
    expect(observed.fees).toBeUndefined();
    const mark = vi.fn().mockResolvedValue(record);
    expect(await persistObservation({ prepare: vi.fn(), mark }, 'durable', observed, 0.01))
      .toMatchObject({ state: 'unknown', reason: 'INVALID_PROVIDER_FILL' });
    expect(mark).toHaveBeenCalledWith('durable', 'unknown', {
      providerOrderId: 'owned-order', clientOrderId: receipt.clientOrderId, status: 'unknown', observedAt: expect.any(Number),
    });
  });

  it('requests quote-currency fees on closing orders but still verifies the receipt', async () => {
    const createOrder = vi.fn().mockResolvedValue({ id: 'owned-order', status: 'open', filled: 0 });
    const adapter = new KrakenExecutionAdapter({ createOrder, cancelOrder: vi.fn(), fetchOrder: vi.fn() });
    await adapter.submit(record.intent);
    expect(createOrder.mock.calls[0][5]).toMatchObject({ oflags: 'fciq' });
  });
  it.each([
    ['another order', { providerOrderId: 'foreign-order' }, 'PROVIDER_ORDER_MISMATCH'],
    ['missing order identity', { providerOrderId: undefined }, 'PROVIDER_ORDER_MISMATCH'],
    ['regressing fill', { filledQuantity: 0.002 }, 'PROVIDER_FILL_REGRESSED'],
    ['lost cumulative fill', { filledQuantity: undefined }, 'PROVIDER_FILL_REGRESSED'],
    ['regressing fees', { fees: 0.1 }, 'PROVIDER_FILL_REGRESSED'],
  ])('preserves trusted evidence after %s', async (_name, change, reason) => {
    const mark = vi.fn().mockResolvedValue(record);
    const ledger: LiveExecutionLedger = { prepare: vi.fn(), mark };
    const result = await persistObservation(ledger, 'durable', { ...receipt, ...change }, 0.01, record);
    expect(result).toMatchObject({ state: 'unknown', reason });
    expect(mark).toHaveBeenCalledExactlyOnceWith('durable', 'unknown');
    expect(result.receipt).toBeUndefined();
  });

  it('accepts a canceled remainder while retaining a racing cumulative fill', async () => {
    const mark = vi.fn().mockResolvedValue(record);
    const final: ProviderReceipt = { ...receipt, status: 'canceled', filledQuantity: 0.006, fees: 0.6 };
    expect(await persistObservation({ prepare: vi.fn(), mark }, 'durable', final, 0.01, record))
      .toMatchObject({ state: 'canceled', receipt: final });
    expect(mark).toHaveBeenCalledExactlyOnceWith('durable', 'canceled', final);
  });

  it('never substitutes a limit price for an unknown execution price', async () => {
    const adapter = new KrakenExecutionAdapter({ createOrder: vi.fn(), cancelOrder: vi.fn(),
      fetchOrder: vi.fn().mockResolvedValue({ id: 'owned-order', status: 'canceled', filled: 0.004,
        price: 51_000, fee: { cost: 0.4, currency: 'USD' } }) });
    const observed = await adapter.reconcile(record);
    expect(observed.averagePrice).toBeUndefined();
    const mark = vi.fn().mockResolvedValue(record);
    expect(await persistObservation({ prepare: vi.fn(), mark }, 'durable', observed, 0.01, record))
      .toMatchObject({ state: 'unknown', reason: 'INVALID_PROVIDER_FILL' });
  });

  it.each([NaN, Infinity])('rejects invalid observation time %s before applying a partial fill', async observedAt => {
    const mark = vi.fn().mockResolvedValue(record);
    expect(await persistObservation({ prepare: vi.fn(), mark }, 'durable', { ...receipt, observedAt }, 0.01))
      .toMatchObject({ state: 'unknown', reason: 'INVALID_PROVIDER_RECEIPT' });
    expect(mark).toHaveBeenCalledExactlyOnceWith('durable', 'unknown');
  });
});
