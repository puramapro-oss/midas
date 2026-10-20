import { describe, expect, it, vi } from 'vitest';
import { createMetaApiTradeTransport } from './provider-transports';

const deal = { id: 'fixture-deal', orderId: '42', positionId: 'p42',
  volume: 0.01, price: 2400, commission: -0.02, swap: 0 };
function fixture(deals: unknown[], history: unknown[] = [{ id: '42', positionId: 'p42', state: 'ORDER_STATE_FILLED' }]) {
  const fetchImpl = vi.fn()
    .mockResolvedValueOnce(new Response('{}', { status: 404 }))
    .mockResolvedValueOnce(new Response(JSON.stringify(history), { status: 200 }))
    .mockResolvedValueOnce(new Response(JSON.stringify(deals), { status: 200 }));
  return { fetchImpl, transport: createMetaApiTradeTransport({ token: 'synthetic-only', accountId: 'isolated-account',
    region: 'new-york', fetchImpl: fetchImpl as typeof fetch }) };
}

describe('historical MetaApi evidence must not invent fills or zero fees', () => {
  it.each([
    ['missing commission', { ...deal, commission: undefined }],
    ['missing swap', { ...deal, swap: undefined }],
    ['null commission', { ...deal, commission: null }],
    ['empty commission', { ...deal, commission: '' }],
    ['string volume', { ...deal, volume: '0.01' }],
    ['negative volume', { ...deal, volume: -0.01 }],
    ['zero price', { ...deal, price: 0 }],
    ['missing deal id', { ...deal, id: undefined }],
    ['wrong position', { ...deal, positionId: 'another-position' }],
  ])('refuses %s rather than certifying an execution', async (_label, invalid) => {
    const { transport, fetchImpl } = fixture([invalid]);
    await expect(transport.readOrder('42')).rejects.toThrow('METAAPI_DEAL_EVIDENCE_INVALID');
    expect(fetchImpl.mock.calls.every(([, init]) => init.method === undefined)).toBe(true);
  });

  it('coalesces repeated identical deal ids without doubling cumulative quantity or costs', async () => {
    const { transport } = fixture([deal, { ...deal }]);
    await expect(transport.readOrder('42')).resolves.toMatchObject({
      filledVolume: 0.01, openPrice: 2400, commission: 0.02,
    });
  });
  it('rejects contradictory observations for one deal id', async () => {
    const { transport } = fixture([deal, { ...deal, commission: -0.03 }]);
    await expect(transport.readOrder('42')).rejects.toThrow('METAAPI_DEAL_EVIDENCE_CONFLICT');
  });
  it('rejects a history ticket mismatch before reading another position', async () => {
    const { transport, fetchImpl } = fixture([deal], [{ id: 'wrong-order', positionId: 'p42' }]);
    await expect(transport.readOrder('42')).rejects.toThrow('METAAPI_HISTORY_IDENTITY_MISMATCH');
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
  it('does not invent the position id from the order ticket', async () => {
    const { transport, fetchImpl } = fixture([deal], [{ id: '42', state: 'ORDER_STATE_FILLED' }]);
    await expect(transport.readOrder('42')).rejects.toThrow('METAAPI_POSITION_ID_UNAVAILABLE');
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
  it('can confirm a never-filled cancellation without inventing a position or deals', async () => {
    const { transport, fetchImpl } = fixture([], [{ id: '42', state: 'ORDER_STATE_CANCELED', volume: 0.01, currentVolume: 0.01 }]);
    await expect(transport.readOrder('42')).resolves.toMatchObject({ id: '42', filledVolume: 0 });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
  it('does not certify fees when history has no matching deals', async () => {
    const { transport } = fixture([], [{ id: '42', positionId: 'p42', state: 'ORDER_STATE_FILLED',
      volume: 0.01, currentVolume: 0, commission: 0 }]);
    expect((await transport.readOrder('42') as { commission?: number }).commission).toBeUndefined();
  });
  it('rejects overflowing aggregated values', async () => {
    const { transport } = fixture([{ ...deal, volume: 1e308, price: 1e308 }]);
    await expect(transport.readOrder('42')).rejects.toThrow('METAAPI_DEAL_AGGREGATE_INVALID');
  });
  it('sums distinct valid fills and excludes deals for another order', async () => {
    const { transport } = fixture([deal, { ...deal, id: 'second', volume: 0.02, price: 2430, commission: -0.04 },
      { ...deal, id: 'unrelated', orderId: '99', positionId: 'p42', volume: 1 }]);
    await expect(transport.readOrder('42')).resolves.toMatchObject({
      filledVolume: 0.03, openPrice: 2420, commission: 0.06,
    });
  });
});
