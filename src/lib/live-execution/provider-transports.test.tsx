import { describe, expect, it, vi } from 'vitest';
import { createMetaApiTradeTransport } from './provider-transports';

describe('MetaApi live transport', () => {
  it('uses the documented trade endpoint and a bounded opaque client id', async () => {
    const fetchMock = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) =>
      new Response(JSON.stringify({ stringCode: 'TRADE_RETCODE_DONE', orderId: '42' }), { status: 200 }));
    const transport = createMetaApiTradeTransport({ token: 'private-token', accountId: 'account', region: 'new-york', fetchImpl: fetchMock as typeof fetch });
    await transport.trade({ actionType: 'ORDER_TYPE_BUY', symbol: 'EURUSD', volume: 0.01,
      comment: '12345678-1234-4234-8234-123456789012' });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain('/users/current/accounts/account/trade');
    const body = JSON.parse(String(init.body));
    expect(body.comment).toBeUndefined();
    expect(body.clientId).toMatch(/^MD_[0-9a-f]{16}$/);
    expect(url).not.toContain('private-token');
    expect(String(init.body)).not.toContain('private-token');
    expect((init.headers as Record<string, string>)['auth-token']).toBe('private-token');
  });

  it('falls back from an absent open order to exact history ticket lookup', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response('{}', { status: 404 }))
      .mockResolvedValueOnce(new Response(JSON.stringify([{ id: '42', positionId: 'p42', state: 'ORDER_STATE_FILLED' }]), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify([
        { id: 'd1', orderId: '42', positionId: 'p42', volume: 0.01, price: 1.25, commission: -0.2, swap: 0 },
        { id: 'd2', orderId: '99', positionId: 'p42', volume: 0.01, price: 1.5, commission: -0.3, swap: 0 },
      ]), { status: 200 }));
    const transport = createMetaApiTradeTransport({ token: 'private-token', accountId: 'account', region: 'new-york', fetchImpl: fetchMock as typeof fetch });
    await expect(transport.readOrder('42')).resolves.toMatchObject({ id: '42', filledVolume: 0.01, openPrice: 1.25, commission: 0.2 });
    expect(String(fetchMock.mock.calls[1][0])).toContain('/history-orders/ticket/42');
    expect(String(fetchMock.mock.calls[2][0])).toContain('/history-deals/position/p42');
  });
});


describe('MetaApi response-body deadline', () => {
  it('keeps cancellation active after headers until JSON has been consumed', async () => {
    vi.useFakeTimers();
    try {
      let signal: AbortSignal | undefined;
      const json = vi.fn(() => new Promise((_resolve, reject) => {
        signal!.addEventListener('abort', () => reject(new Error('body-aborted')), { once: true });
      }));
      const fetchImpl = vi.fn(async (_url: unknown, init?: RequestInit) => {
        signal = init?.signal as AbortSignal;
        return { ok: true, json } as unknown as Response;
      });
      const transport = createMetaApiTradeTransport({ token: 'synthetic', accountId: 'account', region: 'new-york',
        fetchImpl: fetchImpl as typeof fetch, timeoutMs: 1000 });
      const pending = transport.readOrder('42').catch(error => error);
      await vi.advanceTimersByTimeAsync(1001);
      expect(signal?.aborted).toBe(true);
      expect(await pending).toMatchObject({ message: 'body-aborted' });
      expect(fetchImpl).toHaveBeenCalledOnce();
    } finally { vi.useRealTimers(); }
  });
});
