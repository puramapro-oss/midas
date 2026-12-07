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

const request = { provider: 'metaapi' as const, symbol: 'LTCUSD', side: 'buy' as const,
  quantity: 0.01, expectedPrice: 60, stopLoss: 59, takeProfit: 62 };
const fetchMock = vi.fn<typeof fetch>();
const fixtureAccount = { balance: 200, equity: 200, currency: 'USD', margin: 0, freeMargin: 200,
  server: 'VantageMarkets-Live 6', platform: 'mt4' as const, type: 'ACCOUNT_TRADE_MODE_REAL',
  tradeAllowed: true, investorMode: false };

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockReset().mockImplementation(async () => Response.json({ margin: 3 }));
  for (const [name, value] of Object.entries({ MIDAS_PERSONAL_OWNER_ID: 'owner', METAAPI_ACCOUNT_ID: 'fixture-account',
    METAAPI_TOKEN: 'synthetic-token', METAAPI_REGION: 'london' })) vi.stubEnv(name, value);
  mocks.account.mockReset().mockResolvedValue(fixtureAccount);
  mocks.quote.mockReset().mockImplementation(async () => ({ bid: 59.99, ask: 60.01, last: 60, timestamp: Date.now() }));
  mocks.specification.mockReset().mockResolvedValue({ profitCurrency: 'USD', contractSize: 100,
    minVolume: 0.01, maxVolume: 10, volumeStep: 0.01,
    tradeMode: 'SYMBOL_TRADE_MODE_FULL', priceCalculationMode: 'SYMBOL_CALC_MODE_CFD',
    allowedOrderTypes: ['SYMBOL_ORDER_MARKET', 'SYMBOL_ORDER_LIMIT', 'SYMBOL_ORDER_SL', 'SYMBOL_ORDER_TP'],
    tickSize: .01, point: .01, stopsLevel: 0, freezeLevel: 0 });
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

it('refuses MetaApi admission before margin, token, or provider calls', async () => {
  await expect(loadServerLiveAdmission('owner', request)).rejects.toThrow('METAAPI_OPERATIONAL_PATH_RETIRED');
  expect(fetchMock).not.toHaveBeenCalled();
  expect(mocks.account).not.toHaveBeenCalled();
  expect(mocks.root).not.toHaveBeenCalled();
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

