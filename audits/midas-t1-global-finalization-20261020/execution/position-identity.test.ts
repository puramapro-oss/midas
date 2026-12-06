import { afterEach, expect, it, vi } from 'vitest';
import { persistObservation } from '../../../src/lib/live-execution/engine';
import { MetaApiExecutionAdapter } from '../../../src/lib/live-execution/adapters';
import type { LiveExecutionRecord, ProviderReceipt } from '../../../src/lib/live-execution/types';

// No credentials, environment mutation or external requests. A contradictory
// provider observation must not rewrite the position targeted by a future close.
afterEach(() => vi.restoreAllMocks());
const previous: LiveExecutionRecord = {
  intent: { idempotencyKey: 'simulation-partial-0001', ownerId: 'synthetic-owner', credentialOwnerId: 'synthetic-owner',
    provider: 'metaapi', symbol: 'ETHUSD', side: 'buy', type: 'market', quantity: 0.01,
    stopLoss: 2390, takeProfit: 2420, expectedPrice: 2400, operation: 'open' },
  state: 'submitted', providerOrderId: 'order-42', updatedAt: 1000,
  receipt: { providerOrderId: 'order-42', providerPositionId: 'position-42', clientOrderId: 'simulation-partial-0001',
    status: 'partially_filled', filledQuantity: 0.005, averagePrice: 2400, fees: 0.01, observedAt: 1000 },
};

it.each(['foreign-position', undefined])('preserves the known MetaApi position when a later observation reports %s', async positionId => {
  const network = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('NETWORK_FORBIDDEN'));
  const transport = { trade: vi.fn(), readOrder: vi.fn().mockResolvedValue({
    id: 'order-42', positionId, state: 'ORDER_STATE_FILLED', filledVolume: 0.01,
    openPrice: 2400, commission: -0.02, time: 1100,
  }) };
  const adapter = new MetaApiExecutionAdapter(transport);
  const receipt = await adapter.reconcile(previous);
  const mark = vi.fn().mockResolvedValue(previous);
  const result = await persistObservation({ prepare: vi.fn(), mark }, 'synthetic-durable-42', receipt, 0.01, previous);
  expect(result).toMatchObject({ state: 'unknown', reason: 'PROVIDER_POSITION_MISMATCH' });
  expect(mark).toHaveBeenCalledExactlyOnceWith('synthetic-durable-42', 'unknown');
  expect(transport.trade).not.toHaveBeenCalled();
  expect(network).not.toHaveBeenCalled();
});

it('accepts progression only when the order and position remain consistent', async () => {
  const receipt: ProviderReceipt = { ...previous.receipt!, status: 'filled', filledQuantity: 0.01,
    fees: 0.02, observedAt: 1100 };
  const mark = vi.fn().mockResolvedValue(previous);
  expect(await persistObservation({ prepare: vi.fn(), mark }, 'synthetic-durable-42', receipt, 0.01, previous))
    .toMatchObject({ state: 'confirmed', receipt });
});
