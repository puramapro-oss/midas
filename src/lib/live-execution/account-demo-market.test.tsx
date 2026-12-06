import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMetaApiDemoMarketReader, type DemoMarketContext, type DemoMarketOptions } from './account-demo-market';
import type { ExecutionAccountScope, LiveExecutionIntent } from './types';

const time = Date.parse('2026-10-26T23:00:00Z');
const scope: ExecutionAccountScope = { ownerId: 'owner-a', provider: 'metaapi', accountId: 'mt5-demo', environment: 'demo' };
const intent: LiveExecutionIntent = { accountScope: scope, ownerId: scope.ownerId, credentialOwnerId: scope.ownerId,
  provider: 'metaapi', idempotencyKey: 'reader-test-01', symbol: 'ETHUSD', type: 'market', side: 'buy',
  quantity: 0.01, expectedPrice: 100, stopLoss: 90, takeProfit: 110 };
function setup(overrides: Partial<DemoMarketOptions> = {}) {
  const account = { type: 'ACCOUNT_TRADE_MODE_DEMO', platform: 'mt5', broker: 'Vantage', login: 'synthetic-login',
    server: 'Vantage-Demo', tradeAllowed: true, investorMode: false, currency: 'USD', freeMargin: 1000 };
  const spec = { symbol: 'ETHUSD', profitCurrency: 'USD', minVolume: 0.01, maxVolume: 1, volumeStep: 0.01,
    contractSize: 1, tradeMode: 'SYMBOL_TRADE_MODE_FULL', priceCalculationMode: 'SYMBOL_CALC_MODE_CFD',
    allowedOrderTypes: ['SYMBOL_ORDER_MARKET', 'SYMBOL_ORDER_LIMIT', 'SYMBOL_ORDER_SL', 'SYMBOL_ORDER_TP'],
    tickSize: 0.01, point: 0.01, stopsLevel: 10, freezeLevel: 10 };
  const quote = { symbol: 'ETHUSD', bid: 99.99, ask: 100, time: new Date(time).toISOString() };
  const fetcher = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const path = String(url);
    if (!path.includes('/accounts/mt5-demo/')) throw new Error('REAL_ACCOUNT_IO');
    if (path.endsWith('/account-information')) return Response.json(account);
    if (path.endsWith('/specification')) return Response.json(spec);
    if (path.endsWith('/current-price')) return Response.json(quote);
    if (path.endsWith('/calculate-margin') && init?.method === 'POST') return Response.json({ margin: 1 });
    throw new Error('ORDER_OR_UNEXPECTED_ENDPOINT');
  });
  const options: DemoMarketOptions = { scope: { ...scope }, token: 'synthetic-demo', realToken: 'synthetic-real', realAccountId: 'mt4-real',
    expectedLogin: 'synthetic-login', expectedServer: 'Vantage-Demo', region: 'new-york', symbols: ['ETHUSD', 'LTCUSD'],
    maxAgeMs: 5000, maxSpreadBps: 25, maxSlippageBps: 20, minimumFreeMarginAfterOrder: 10, minReadIntervalMs: 1000,
    fetchImpl: fetcher, ...overrides };
  const read = createMetaApiDemoMarketReader(options);
  const call = (value: LiveExecutionIntent = structuredClone(intent), purpose: DemoMarketContext['purpose'] = 'execute') =>
    read(value.symbol, scope, { intent: value, purpose });
  return { account, spec, quote, fetcher, options, read, call };
}
beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(time); });
afterEach(() => { vi.useRealTimers(); });

describe('credential-bound MT5 demo market composition', () => {
  it('rejects untyped provider margin without an order call', async () => {
    const f = setup();
    await expect(f.call()).rejects.toThrow('DEMO_MARGIN_UNIT_UNPROVEN');
    expect(f.fetcher).toHaveBeenCalledTimes(4);
    const [url, init] = f.fetcher.mock.calls[3];
    expect(String(url)).toMatch(/\/calculate-margin$/);
    expect(JSON.parse(String(init?.body))).toEqual({ symbol: 'ETHUSD', type: 'ORDER_TYPE_BUY', volume: 0.01, openPrice: 100 });
    for (const [, request] of f.fetcher.mock.calls) {
      expect(request?.redirect).toBe('error');
      expect(request?.headers).toMatchObject({ 'auth-token': 'synthetic-demo' });
    }
  });
  it('pins mutable config and coalesces identical concurrent requests into one bounded observation', async () => {
    const f = setup(); const request = structuredClone(intent);
    const first = f.call(request, 'modifyProtection'); const second = f.call(structuredClone(intent), 'modifyProtection');
    request.symbol = 'OTHER'; f.options.scope.accountId = 'mt4-real'; f.options.token = 'synthetic-real';
    const [a, b] = await Promise.all([first, second]);
    expect(f.fetcher).toHaveBeenCalledTimes(3); expect(a).toEqual(b); expect(a).not.toBe(b);
    a.quantityMultiplier = 999; expect(b.quantityMultiplier).toBe(1);
  });
  it('rejects foreign owner/account/provider, unlisted symbol and real scope before I/O', async () => {
    const f = setup();
    for (const changed of [{ accountScope: { ...scope, environment: 'real' as const } }, { ownerId: 'foreign' },
      { credentialOwnerId: 'foreign' }, { provider: 'kraken' as const }, { symbol: 'UNKNOWN' }]) {
      await expect(f.call({ ...intent, ...changed })).rejects.toThrow('EXECUTION_ACCOUNT_MISMATCH');
    }
    expect(f.fetcher).not.toHaveBeenCalled();
  });
  it.each([{ token: 'synthetic-real' }, { realAccountId: 'mt5-demo' }, { maxAgeMs: 5001 }, { minReadIntervalMs: 999 },
    { symbols: ['ETHUSD', 'ETHUSD'] }, { minimumFreeMarginAfterOrder: NaN }])('rejects invalid isolation/budget %j', changed => {
    expect(() => setup(changed)).toThrow('DEMO_MARKET_CONFIGURATION_INVALID');
  });
  it.each([{ type: 'ACCOUNT_TRADE_MODE_REAL' }, { platform: 'mt4' }, { login: 'other' }, { server: 'other' },
    { investorMode: true }, { tradeAllowed: false }, { currency: 'EUR' }])('rejects identity/permission drift %j', changed => {
    const f = setup(); Object.assign(f.account, changed);
    return expect(f.call()).rejects.toThrow('DEMO_IDENTITY_OR_PERMISSION_CHANGED');
  });
  it.each([{ profitCurrency: 'EUR' }, { contractSize: NaN }, { volumeStep: 0 }, { symbol: 'OTHER' }])('rejects unsafe contract %j', changed => {
    const f = setup(); Object.assign(f.spec, changed);
    return expect(f.call()).rejects.toThrow('DEMO_CONTRACT_UNSUPPORTED');
  });
  it.each([0, 0.015, 2, NaN])('rejects invalid volume %s before margin', async quantity => {
    const f = setup(); await expect(f.call({ ...intent, quantity })).rejects.toThrow('DEMO_VOLUME_INVALID');
    expect(f.fetcher).toHaveBeenCalledTimes(2);
  });
  it.each([-1, 1, -5001])('rejects future, negative or expired quote offset %s', async offset => {
    const f = setup(); f.quote.time = new Date(offset === -1 ? -1 : time + offset).toISOString();
    await expect(f.call()).rejects.toThrow('MARKET_DATA_STALE'); expect(f.fetcher).toHaveBeenCalledTimes(3);
  });
  it('rejects excessive spread or slippage and unsupported SL/TP', async () => {
    const f = setup(); f.quote.bid = 90;
    await expect(f.call()).rejects.toThrow('DEMO_SPREAD_OR_SLIPPAGE_EXCEEDED');
    const g = setup(); await expect(g.call({ ...intent, expectedPrice: 99 })).rejects.toThrow('DEMO_SPREAD_OR_SLIPPAGE_EXCEEDED');
    const h = setup(); h.spec.allowedOrderTypes = ['SYMBOL_ORDER_MARKET'];
    await expect(h.call()).rejects.toThrow('METAAPI_REQUIRED_PROTECTION_UNSUPPORTED');
  });
  it('rejects non-linear valuation and never infers margin units from numeric values', async () => {
    const f = setup(); f.spec.priceCalculationMode = 'SYMBOL_CALC_MODE_FUTURES';
    await expect(f.call()).rejects.toThrow('METAAPI_CONTRACT_VALUATION_UNSUPPORTED');
    const g = setup(); g.account.freeMargin = 11;
    await expect(g.call()).rejects.toThrow('DEMO_MARGIN_UNIT_UNPROVEN');
  });
  it('rechecks quote freshness after the non-executing margin calculation', async () => {
    const f = setup(); f.fetcher.mockImplementationOnce(async () => Response.json(f.account))
      .mockImplementationOnce(async () => Response.json(f.spec)).mockImplementationOnce(async () => Response.json(f.quote))
      .mockImplementationOnce(async () => { vi.setSystemTime(time + 5001); return Response.json({ margin: 1 }); });
    await expect(f.call()).rejects.toThrow('MARKET_DATA_STALE');
  });
  it('shares Retry-After across symbols and margin, with no retry or stale success', async () => {
    const f = setup(); f.fetcher.mockResolvedValueOnce(new Response(null, { status: 429, headers: { 'Retry-After': '30' } }));
    await expect(f.call()).rejects.toThrow('DEMO_PROVIDER_COOLDOWN');
    vi.setSystemTime(time + 2000);
    await expect(f.call({ ...intent, symbol: 'LTCUSD' })).rejects.toThrow('DEMO_PROVIDER_COOLDOWN');
    expect(f.fetcher).toHaveBeenCalledTimes(1);
    vi.setSystemTime(time + 30001); f.quote.time = new Date(time + 30001).toISOString();
    await expect(f.call(structuredClone(intent), 'modifyProtection')).resolves.toMatchObject({ tradingPermission: 'enabled' });
  });
  it('limits cadence, and rejects a different concurrent request rather than queueing it', async () => {
    const f = setup(); const first = f.call(structuredClone(intent), 'modifyProtection');
    await expect(f.call({ ...intent, idempotencyKey: 'other-request' })).rejects.toThrow('DEMO_READ_CAPACITY');
    await first; await expect(f.call(structuredClone(intent), 'modifyProtection')).rejects.toThrow('DEMO_READ_CADENCE');
    expect(f.fetcher).toHaveBeenCalledTimes(3);
  });
  it('does not request opening margin for a close or protection change', async () => {
    for (const [value, purpose] of [[{ ...intent, operation: 'close' }, 'execute'], [intent, 'modifyProtection']] as const) {
      const f = setup(); await f.call(value, purpose); expect(f.fetcher).toHaveBeenCalledTimes(3);
    }
  });
  it('does not expose private provider bodies or network errors', async () => {
    const f = setup(); f.fetcher.mockRejectedValueOnce(new Error('synthetic-private-body'));
    await expect(f.call()).rejects.toThrow(/^DEMO_OBSERVATION_UNAVAILABLE$/);
    expect(f.fetcher).toHaveBeenCalledTimes(1);
  });
  it('redacts a private failure during margin calculation', async () => {
    const f = setup(); f.fetcher.mockResolvedValueOnce(Response.json(f.account)).mockResolvedValueOnce(Response.json(f.spec))
      .mockResolvedValueOnce(Response.json(f.quote)).mockRejectedValueOnce(new Error('synthetic-private-body'));
    await expect(f.call()).rejects.toThrow(/^DEMO_MARGIN_UNAVAILABLE$/);
  });
});
