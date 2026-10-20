import { expect, it, vi } from 'vitest';
import { liveIntentSchema } from './service';
import { createMetaApiTradeTransport } from './provider-transports';
import { isMetaApiBrokerSymbol } from './metaapi-symbol';

const request = { provider: 'metaapi', idempotencyKey: 'symbol-test-only', side: 'buy', type: 'market',
  quantity: .01, expectedPrice: 50, stopLoss: 49, takeProfit: 51 };

it.each(['AT&T', 'EURUSD+', 'NAS100.r', 'USNote10Y', 'U'])('preserves real broker symbol %s through schema and margin JSON', async symbol => {
  const parsed = liveIntentSchema.safeParse({ ...request, symbol });
  expect(parsed.success).toBe(true);
  const fetchImpl = vi.fn<typeof fetch>(async () => Response.json({ margin: .05 }));
  const transport = createMetaApiTradeTransport({ token: 'synthetic', accountId: 'fixture', region: 'london', fetchImpl });
  await expect(transport.calculateMargin({ symbol, volume: .01, type: 'ORDER_TYPE_BUY', openPrice: 50 })).resolves.toBe(.05);
  expect(JSON.parse(String(fetchImpl.mock.calls[0][1]?.body)).symbol).toBe(symbol);
  expect(String(fetchImpl.mock.calls[0][0])).toMatch(/\/fixture\/calculate-margin$/);
});

it.each(['../trade', 'EURUSD?token=x', 'EURUSD%2Forders', 'EURUSD\ntrade', '..', '.', 'a/b/c', 'x'.repeat(33)])(
  'rejects path/control syntax %j before network access', async symbol => {
    expect(liveIntentSchema.safeParse({ ...request, symbol }).success).toBe(false);
    const fetchImpl = vi.fn<typeof fetch>();
    const transport = createMetaApiTradeTransport({ token: 'synthetic', accountId: 'fixture', region: 'london', fetchImpl });
    await expect(transport.calculateMargin({ symbol, volume: .01, type: 'ORDER_TYPE_BUY', openPrice: 50 }))
      .rejects.toThrow('METAAPI_MARGIN_INPUT_INVALID');
    expect(fetchImpl).not.toHaveBeenCalled();
  });

it('preserves the existing Kraken symbol boundary and MetaApi currency-pair notation', () => {
  expect(liveIntentSchema.safeParse({ ...request, provider: 'kraken', symbol: 'BTC/USD' }).success).toBe(true);
  expect(liveIntentSchema.safeParse({ ...request, provider: 'kraken', symbol: 'U' }).success).toBe(false);
  expect(liveIntentSchema.safeParse({ ...request, provider: 'kraken', symbol: 'AT&T' }).success).toBe(false);
  expect(liveIntentSchema.safeParse({ ...request, symbol: 'EUR/USD' }).success).toBe(true);
});

it.each([undefined, null, 123, true])('does not coerce non-string values into broker names: %s', value => {
  expect(isMetaApiBrokerSymbol(value as unknown as string)).toBe(false);
});
