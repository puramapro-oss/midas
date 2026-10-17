import { describe, expect, it, vi } from 'vitest';
import { KrakenExecutionAdapter } from './adapters';
import type { LiveExecutionRecord } from './types';

const record: LiveExecutionRecord = {
  intent: { idempotencyKey: 'midas-kraken-cancel-001', ownerId: 'owner', credentialOwnerId: 'owner',
    provider: 'kraken', symbol: 'BTC/USD', side: 'sell', type: 'limit', quantity: 0.01,
    limitPrice: 50_000, expectedPrice: 50_000, stopLoss: 0, takeProfit: 0, operation: 'close' },
  state: 'submitted', providerOrderId: 'kraken-order', updatedAt: 10_000,
};

describe('Kraken cancellation confirmation', () => {
  it('reconciles even when cancel reports an error after a concurrent fill', async () => {
    const adapter = new KrakenExecutionAdapter({ createOrder: vi.fn(),
      fetchOrder: vi.fn().mockResolvedValue({ id: 'kraken-order', status: 'closed', filled: 0.01 }),
      cancelOrder: vi.fn().mockRejectedValue(new Error('EOrder:Unknown order')) });
    expect(await adapter.cancel(record)).toMatchObject({ status: 'filled', filledQuantity: 0.01 });
  });
  it('does not claim cancellation when a failed cancellation leaves a partial order open', async () => {
    const adapter = new KrakenExecutionAdapter({ createOrder: vi.fn(),
      fetchOrder: vi.fn().mockResolvedValue({ id: 'kraken-order', status: 'open', filled: 0.004 }),
      cancelOrder: vi.fn().mockRejectedValue(new Error('request timeout')) });
    expect(await adapter.cancel(record)).toMatchObject({ status: 'partially_filled', filledQuantity: 0.004 });
  });
  it('retains fills completed before cancellation', async () => {
    const fetchOrder = vi.fn().mockResolvedValue({ id: 'kraken-order', status: 'canceled',
      filled: 0.004, average: 50_000, fee: { cost: 0.4, currency: 'USD' } });
    const adapter = new KrakenExecutionAdapter({ createOrder: vi.fn(), fetchOrder,
      cancelOrder: vi.fn().mockResolvedValue({ id: 'kraken-order', status: 'canceled' }) });
    expect(await adapter.cancel(record)).toMatchObject({ status: 'canceled', filledQuantity: 0.004, fees: 0.4 });
    expect(fetchOrder).toHaveBeenCalledWith('kraken-order', 'BTC/USD');
  });

  it('preserves a fill which won the cancellation race', async () => {
    const adapter = new KrakenExecutionAdapter({ createOrder: vi.fn(),
      fetchOrder: vi.fn().mockResolvedValue({ id: 'kraken-order', status: 'closed',
        filled: 0.01, average: 50_000, fee: { cost: 1, currency: 'USD' } }),
      cancelOrder: vi.fn().mockResolvedValue({ id: 'kraken-order', status: 'canceled' }) });
    expect(await adapter.cancel(record)).toMatchObject({ status: 'filled', filledQuantity: 0.01 });
  });

  it('keeps cancellation unconfirmed after a failed provider reread', async () => {
    const adapter = new KrakenExecutionAdapter({ createOrder: vi.fn(),
      fetchOrder: vi.fn().mockRejectedValue(new Error('network unavailable')),
      cancelOrder: vi.fn().mockResolvedValue({ id: 'kraken-order', status: 'canceled' }) });
    await expect(adapter.cancel(record)).rejects.toThrow('network unavailable');
  });
});
