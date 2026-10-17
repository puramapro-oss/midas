import { afterEach, beforeEach, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ root: vi.fn(), account: vi.fn(), quote: vi.fn(), specification: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({ createServiceClient: mocks.root }));
vi.mock('@/lib/brokers/metaapi/connector', () => ({ MetaApiConnector: class {
  connect = async () => undefined;
  disconnect = async () => undefined;
  getMarketSnapshot = mocks.quote;
  getLiveSymbolSpecification = mocks.specification;
  getAccountDetails = mocks.account;
} }));
import { loadServerLiveAdmission } from './server-admission';
import { createMetaApiTradeTransport } from './provider-transports';
import { assertLiveRisk } from './risk';

const request = { provider: 'metaapi' as const, symbol: 'LTCUSD', side: 'buy' as const,
  quantity: 0.01, expectedPrice: 60 };
const fetchMock = vi.fn<typeof fetch>();
const fixtureAccount = { balance: 200, equity: 200, currency: 'USD', margin: 0, freeMargin: 200,
  tradeAllowed: true, investorMode: false };

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockReset().mockImplementation(async () => Response.json({ margin: 3 }));
  for (const [name, value] of Object.entries({ MIDAS_PERSONAL_OWNER_ID: 'owner', METAAPI_ACCOUNT_ID: 'fixture-account',
    METAAPI_TOKEN: 'synthetic-token', METAAPI_REGION: 'london', METAAPI_TRADING_PERMISSION_CONFIRMED: 'true' })) vi.stubEnv(name, value);
  mocks.account.mockReset().mockResolvedValue(fixtureAccount);
  mocks.quote.mockReset().mockImplementation(async () => ({ bid: 59.99, ask: 60.01, last: 60, timestamp: Date.now() }));
  mocks.specification.mockReset().mockResolvedValue({ profitCurrency: 'USD', contractSize: 100,
    minVolume: 0.01, maxVolume: 10, volumeStep: 0.01 });
  const data: Record<string, unknown> = {
    live_trading_authorizations: { credential_source: 'system', status: 'approved', consent_version: 'fixture', broker_connection_id: null },
    user_risk_settings: { emergency_stop: false, max_order_notional: 100, max_exposure: 200, max_daily_loss: 20,
      max_open_positions: 3, max_leverage: 1, max_data_age_ms: 5000, max_spread_bps: 25, max_slippage_bps: 20 },
    system_settings: { trading_halted: false }, subscriptions: [], live_positions: [], live_daily_risk: null,
    legal_acceptances: ['cgu', 'cgv', 'confidentialite'].map(doc_type => ({ doc_type })),
  };
  const client = { schema: () => client, rpc: async () => ({ data: '0', error: null }), from: (table: string) => {
    const result = { data: data[table], error: null };
    const q = { select: () => q, eq: () => q, in: () => q, limit: () => q, maybeSingle: async () => result,
      single: async () => result, then: (resolve: (r: unknown) => void) => resolve(result) }; return q;
  } };
  mocks.root.mockReturnValue(client);
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.useRealTimers(); });

it('calculates provider margin before admission using account-scoped TLS headers and conservative price', async () => {
  const admission = await loadServerLiveAdmission('owner', { ...request, limitPrice: 61 });
  expect(admission.risk.tradingPermission).toBe('enabled');
  expect(fetchMock).toHaveBeenCalledOnce();
  const [url, init] = fetchMock.mock.calls[0];
  expect(url).toBe('https://mt-client-api-v1.london.agiliumtrade.ai/users/current/accounts/fixture-account/calculate-margin');
  expect(init?.redirect).toBe('error');
  expect((init?.headers as Record<string, string>)['auth-token']).toBe('synthetic-token');
  expect(JSON.parse(String(init?.body))).toEqual({ symbol: 'LTCUSD', type: 'ORDER_TYPE_BUY', volume: 0.01, openPrice: 61 });
  await admission.close?.();
});

it.each([401, 403, 429, 503])('fails closed on provider HTTP %s without /trade or credential fallback', async status => {
  fetchMock.mockImplementation(async () => new Response('{}', { status }));
  await expect(loadServerLiveAdmission('owner', request)).rejects.toThrow(`METAAPI_HTTP_${status}`);
  expect(fetchMock).toHaveBeenCalledOnce();
  expect(String(fetchMock.mock.calls[0][0])).toMatch(/\/calculate-margin$/);
});

it.each([{}, { margin: null }, { margin: '3' }, { margin: -1 }])('rejects malformed provider margin %j', async body => {
  fetchMock.mockImplementation(async () => Response.json(body));
  await expect(loadServerLiveAdmission('owner', request)).rejects.toThrow('METAAPI_MARGIN_RESPONSE_INVALID');
});

it.each([0, 2, 3, -1])('denies opening with free margin %s against required margin 3', async freeMargin => {
  mocks.account.mockResolvedValue({ ...fixtureAccount, freeMargin });
  await expect(loadServerLiveAdmission('owner', request)).rejects.toThrow('METAAPI_INSUFFICIENT_FREE_MARGIN');
});

it.each([{ tradeAllowed: false }, { investorMode: true }, { tradeAllowed: undefined }])('checks broker account permission independently: %j', async flags => {
  mocks.account.mockResolvedValue({ ...fixtureAccount, ...flags });
  await expect(loadServerLiveAdmission('owner', request)).rejects.toThrow('METAAPI_ACCOUNT_TRADING_DISABLED');
  expect(fetchMock).not.toHaveBeenCalled();
});

it('does not require opening margin for a close or cancellation', async () => {
  mocks.account.mockResolvedValue({ ...fixtureAccount, freeMargin: -1 });
  await loadServerLiveAdmission('owner', { ...request, operation: 'close' });
  await loadServerLiveAdmission('owner', { ...request, operation: 'open' }, 'cancel');
  expect(fetchMock).not.toHaveBeenCalled();
});

it('does not elevate an unconfirmed trading permission after a successful margin calculation', async () => {
  vi.stubEnv('METAAPI_TRADING_PERMISSION_CONFIRMED', 'false');
  const admission = await loadServerLiveAdmission('owner', request);
  expect(admission.risk.tradingPermission).toBe('unknown');
  expect(admission.connectionState).toBe('unavailable');
  expect(admission.permissions).toEqual(['read']);
});

it('does not replace the notional ceiling with a cheaper margin requirement', async () => {
  const admission = await loadServerLiveAdmission('owner', request);
  expect(() => assertLiveRisk({ ...request, quantity: 0.02, ownerId: 'owner', credentialOwnerId: 'owner',
    idempotencyKey: 'simulation-only', type: 'market', stopLoss: 59, takeProfit: 62 }, admission.risk)).toThrow('MAX_ORDER_NOTIONAL_EXCEEDED');
});

it('retains the account observation deadline across slow margin calculations', async () => {
  vi.useFakeTimers(); vi.setSystemTime(100_000);
  fetchMock.mockImplementation(async () => { vi.setSystemTime(107_000); return Response.json({ margin: 3 }); });
  const admission = await loadServerLiveAdmission('owner', request);
  expect(() => assertLiveRisk({ ...request, ownerId: 'owner', credentialOwnerId: 'owner',
    idempotencyKey: 'simulation-only', type: 'market', stopLoss: 59, takeProfit: 62 }, admission.risk)).toThrow('KILL_SWITCH_STALE');
});

it('rejects invalid margin input before making any network request', async () => {
  const transport = createMetaApiTradeTransport({ token: 'synthetic', accountId: 'fixture', region: 'london', fetchImpl: fetchMock });
  await expect(transport.calculateMargin({ symbol: 'LTCUSD', type: 'ORDER_TYPE_BUY', volume: NaN, openPrice: 60 })).rejects.toThrow('METAAPI_MARGIN_INPUT_INVALID');
  expect(fetchMock).not.toHaveBeenCalled();
});

it('bounds a stalled margin request without retries or trading fallback', async () => {
  vi.useFakeTimers();
  fetchMock.mockImplementation(async (_url, init) => new Promise((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => reject(new Error('simulation-timeout')), { once: true });
  }));
  const transport = createMetaApiTradeTransport({ token: 'synthetic', accountId: 'fixture', region: 'london', fetchImpl: fetchMock, timeoutMs: 1000 });
  const result = transport.calculateMargin({ symbol: 'LTCUSD', type: 'ORDER_TYPE_BUY', volume: 0.01, openPrice: 60 }).catch(error => error);
  await vi.advanceTimersByTimeAsync(1001);
  expect(await result).toMatchObject({ message: 'simulation-timeout' });
  expect(fetchMock).toHaveBeenCalledOnce();
});
