import { describe, expect, it, vi } from 'vitest';
import { MetaApiExecutionAdapter } from './adapters';
import type { LiveExecutionRecord } from './types';

const record: LiveExecutionRecord = {
  intent: { idempotencyKey: 'midas-receipt-test-001', ownerId: 'owner', credentialOwnerId: 'owner',
    provider: 'metaapi', symbol: 'EUR/USD', side: 'buy', type: 'limit', quantity: 0.01,
    limitPrice: 1.12, expectedPrice: 1.12, stopLoss: 1.11, takeProfit: 1.14 },
  state: 'submitted', providerOrderId: 'order-42', updatedAt: 10_000,
};

describe('MetaApi order lifecycle receipts', () => {
  it.each(['ORDER_STATE_PARTIAL', 'ORDER_STATE_CANCELED'])('computes the explicit volume difference for %s', async state => {
    const adapter = new MetaApiExecutionAdapter({ trade: vi.fn(), readOrder: vi.fn().mockResolvedValue({
      id: 'order-42', positionId: 'position-42', state, volume: 0.01, currentVolume: 0.006, openPrice: 1.12,
    }) });
    expect((await adapter.reconcile(record)).filledQuantity).toBeCloseTo(0.004);
  });
  it.each([-1, 0.02, NaN])('never derives a fill from invalid remaining volume %s', async currentVolume => {
    const adapter = new MetaApiExecutionAdapter({ trade: vi.fn(), readOrder: vi.fn().mockResolvedValue({
      id: 'order-42', state: 'ORDER_STATE_PARTIAL', volume: 0.01, currentVolume,
    }) });
    expect((await adapter.reconcile(record)).filledQuantity).toBeUndefined();
  });
  it('rereads after a cancellation timeout rather than losing a concurrent fill', async () => {
    const adapter = new MetaApiExecutionAdapter({ trade: vi.fn().mockRejectedValue(new Error('timeout')),
      readOrder: vi.fn().mockResolvedValue({ id: 'order-42', positionId: 'position-42', state: 'ORDER_STATE_FILLED',
        volume: 0.01, currentVolume: 0, openPrice: 1.12 }) });
    expect(await adapter.cancel(record)).toMatchObject({ status: 'filled', filledQuantity: 0.01 });
  });
  it.each(['TRADE_RETCODE_DONE_PARTIAL', 'ORDER_STATE_PARTIAL'])('preserves partial execution for %s', async code => {
    const adapter = new MetaApiExecutionAdapter({ trade: vi.fn(), readOrder: vi.fn().mockResolvedValue({
      id: 'order-42', positionId: 'position-42', state: code, filledVolume: 0.004, openPrice: 1.12, commission: -0.1,
    }) });
    expect(await adapter.reconcile(record)).toMatchObject({ status: 'partially_filled', filledQuantity: 0.004 });
  });

  it.each(['ORDER_STATE_REQUEST_CANCEL', 'ORDER_STATE_REQUEST_MODIFY', 'ORDER_STATE_REQUEST_ADD'])
  ('keeps an in-flight request nonterminal for %s', async state => {
    const adapter = new MetaApiExecutionAdapter({ trade: vi.fn(), readOrder: vi.fn().mockResolvedValue({
      id: 'order-42', state,
    }) });
    expect(await adapter.reconcile(record)).toMatchObject({ status: 'submitted' });
  });

  it('does not infer a full fill when remaining volume is absent', async () => {
    const adapter = new MetaApiExecutionAdapter({ trade: vi.fn(), readOrder: vi.fn().mockResolvedValue({
      id: 'order-42', state: 'ORDER_STATE_FILLED', volume: 0.01, openPrice: 1.12, commission: 0,
    }) });
    expect((await adapter.reconcile(record)).filledQuantity).toBeUndefined();
  });

  it('rereads an acknowledged cancellation and retains its cumulative partial fill', async () => {
    const trade = vi.fn().mockResolvedValue({ orderId: 'order-42', stringCode: 'TRADE_RETCODE_DONE' });
    const readOrder = vi.fn().mockResolvedValue({ id: 'order-42', positionId: 'position-42', state: 'ORDER_STATE_CANCELED',
      filledVolume: 0.004, openPrice: 1.12, commission: -0.1 });
    const adapter = new MetaApiExecutionAdapter({ trade, readOrder });
    expect(await adapter.cancel(record)).toMatchObject({ status: 'canceled', filledQuantity: 0.004, fees: 0.1 });
    expect(readOrder).toHaveBeenCalledWith('order-42');
  });

  it('does not claim cancellation when the order filled during the race', async () => {
    const adapter = new MetaApiExecutionAdapter({
      trade: vi.fn().mockResolvedValue({ orderId: 'order-42', stringCode: 'TRADE_RETCODE_DONE' }),
      readOrder: vi.fn().mockResolvedValue({ id: 'order-42', positionId: 'position-42', state: 'ORDER_STATE_FILLED',
        filledVolume: 0.01, openPrice: 1.12, commission: -0.2 }),
    });
    expect(await adapter.cancel(record)).toMatchObject({ status: 'filled', filledQuantity: 0.01 });
  });

  it('keeps cancellation unconfirmed when its subsequent read fails', async () => {
    const adapter = new MetaApiExecutionAdapter({
      trade: vi.fn().mockResolvedValue({ orderId: 'order-42', stringCode: 'TRADE_RETCODE_DONE' }),
      readOrder: vi.fn().mockRejectedValue(new Error('network unavailable')),
    });
    await expect(adapter.cancel(record)).rejects.toThrow('network unavailable');
  });
});
