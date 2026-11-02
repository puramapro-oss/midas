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
import { assertLiveRisk } from './risk';

import { executeLiveIntent } from './engine';
import type { LiveExecutionIntent } from './types';

const request = { provider: 'metaapi' as const, symbol: 'LTCUSD', side: 'buy' as const,
  quantity: 0.01, expectedPrice: 60, stopLoss: 59, takeProfit: 62 };
const fetchMock = vi.fn<typeof fetch>();
const fixtureAccount = { balance: 200, equity: 200, currency: 'USD', margin: 0, freeMargin: 200,
  server: 'VantageMarkets-Live 6', platform: 'mt4' as const, type: 'ACCOUNT_TRADE_MODE_REAL',
  tradeAllowed: true, investorMode: false };

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockReset().mockImplementation(async (url) => {
    if (!String(url).endsWith('/calculate-margin')) throw new Error('UNEXPECTED_PROVIDER_CALL');
    return Response.json({ margin: 3 });
  });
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


it('positive control: correctly priced request remains admitted by the local risk kernel', async () => {
  const admission = await loadServerLiveAdmission('owner', request);
  expect(() => assertLiveRisk({ ...request, ownerId: 'owner', credentialOwnerId: 'owner',
    idempotencyKey: 'simulation-control', type: 'market' }, admission.risk)).not.toThrow();
  expect(fetchMock.mock.calls.every(([url]) => String(url).endsWith('/calculate-margin'))).toBe(true);
});
it('rejects a client price understating actual notional above the server ceiling', async () => {
  const understated = { ...request, quantity: 0.02, expectedPrice: 1, stopLoss: 0.5 };
  const admission = await loadServerLiveAdmission('owner', understated);
  expect(understated.quantity * admission.risk.quantityMultiplier * 60.01).toBeGreaterThan(admission.risk.limits.maxOrderNotional);
  expect(() => assertLiveRisk({ ...understated, ownerId: 'owner', credentialOwnerId: 'owner',
    idempotencyKey: 'simulation-understated', type: 'market' }, admission.risk)).toThrow();
});
it('rejects adverse quote drift beyond the configured slippage ceiling', async () => {
  const drifted = { ...request, expectedPrice: 59, stopLoss: 58 };
  const admission = await loadServerLiveAdmission('owner', drifted);
  expect((60.01 / drifted.expectedPrice - 1) * 10000).toBeGreaterThan(admission.risk.limits.maxSlippageBps);
  expect(() => assertLiveRisk({ ...drifted, ownerId: 'owner', credentialOwnerId: 'owner',
    idempotencyKey: 'simulation-slippage', type: 'market' }, admission.risk)).toThrow();
});

function intentFor(change: Partial<LiveExecutionIntent> = {}): LiveExecutionIntent {
  return { ...request, ownerId: 'owner', credentialOwnerId: 'owner', idempotencyKey: 'simulation-price-boundary',
    type: 'market', ...change };
}

it.each(['buy', 'sell'] as const)('uses the server price for %s notional even when slippage would allow it', async side => {
  const intent = intentFor({ side, quantity: .02, expectedPrice: 59,
    stopLoss: side === 'buy' ? 58 : 62, takeProfit: side === 'buy' ? 62 : 58 });
  const { risk } = await loadServerLiveAdmission('owner', intent);
  expect(risk.referencePrice).toBe(60.01);
  // Isolate the notional gate; a slippage rejection alone would hide F1.
  expect(() => assertLiveRisk(intent, { ...risk, limits: { ...risk.limits, maxSlippageBps: 10000 } }))
    .toThrow('MAX_ORDER_NOTIONAL_EXCEEDED');
});

it('uses the server price for aggregate exposure and preserves the durable payload', async () => {
  const intent = intentFor({ quantity: .02, expectedPrice: 59, stopLoss: 58 });
  const before = structuredClone(intent);
  const { risk } = await loadServerLiveAdmission('owner', intent);
  expect(() => assertLiveRisk(intent, { ...risk, currentExposure: 80,
    limits: { ...risk.limits, maxOrderNotional: 200, maxSlippageBps: 10000 } })).toThrow('MAX_EXPOSURE_EXCEEDED');
  expect(intent).toEqual(before);
});

it.each([
  ['buy', 'market', 59, undefined, 58, 62, 60.01],
  ['sell', 'market', 61, undefined, 62, 58, 59.99],
  ['buy', 'limit', 59, 58, 57, 62, 60.01],
  ['sell', 'limit', 61, 62, 63, 58, 59.99],
] as const)('measures executable quote drift for %s %s', async (side, type, expectedPrice, limitPrice, stopLoss, takeProfit, executable) => {
  const intent = intentFor({ side, type, expectedPrice, limitPrice, stopLoss, takeProfit });
  const { risk } = await loadServerLiveAdmission('owner', intent);
  expect(risk.estimatedSlippageBps).toBeCloseTo(Math.abs(executable - expectedPrice) / expectedPrice * 10000, 8);
  expect(() => assertLiveRisk(intent, risk)).toThrow('MAX_SLIPPAGE_EXCEEDED');
});

it.each(['buy', 'sell'] as const)('admits a correctly priced %s while keeping the spread floor', async side => {
  const intent = intentFor({ side, stopLoss: side === 'buy' ? 59 : 62, takeProfit: side === 'buy' ? 62 : 59 });
  const { risk } = await loadServerLiveAdmission('owner', intent);
  expect(risk.estimatedSlippageBps).toBeGreaterThanOrEqual(risk.observedSpreadBps / 2);
  expect(() => assertLiveRisk(intent, risk)).not.toThrow();
});

it.each([undefined, NaN, Infinity, 0, -1])('refuses missing or invalid server reference %s', async referencePrice => {
  const intent = intentFor();
  const { risk } = await loadServerLiveAdmission('owner', intent);
  expect(() => assertLiveRisk(intent, { ...risk, referencePrice: referencePrice as number })).toThrow('INVALID_RISK_INPUT');
});

it.each([{ ask: NaN }, { ask: Infinity }, { ask: 0 }, { bid: -1 }, { bid: 61 }, { last: 0 }])
('refuses invalid server quote %j before the margin transport', async delta => {
  mocks.quote.mockResolvedValue({ bid: 59.99, ask: 60.01, last: 60, timestamp: Date.now(), ...delta });
  await expect(loadServerLiveAdmission('owner', request)).rejects.toThrow('METAAPI_QUOTE_INVALID');
  expect(fetchMock).not.toHaveBeenCalled();
});

it('keeps stale quote rejection', async () => {
  mocks.quote.mockResolvedValue({ bid: 59.99, ask: 60.01, last: 60, timestamp: Date.now() - 10000 });
  const { risk } = await loadServerLiveAdmission('owner', request);
  expect(() => assertLiveRisk(intentFor(), risk)).toThrow('MARKET_DATA_STALE');
});

it('enforces the stricter central ceiling before journal or provider mutation', async () => {
  const intent = intentFor({ quantity: .02 });
  const admission = await loadServerLiveAdmission('owner', intent);
  const prepare = vi.fn(), submit = vi.fn();
  const environment = { LIVE_TRADING_ENABLED: 'true', MIDAS_D2_DECISION: 'LIVE_APPROVED',
    NIYAMA_LIVE_EXECUTION: 'APPROVED', LIVE_TRADING_APPROVAL_REF: 'simulation-only',
    MIDAS_VANTAGE_RISK_MAX_ORDER_NOTIONAL: '120', MIDAS_VANTAGE_RISK_MAX_EXPOSURE: '200',
    MIDAS_VANTAGE_RISK_MAX_DAILY_LOSS: '20', MIDAS_VANTAGE_RISK_MAX_OPEN_POSITIONS: '3',
    MIDAS_VANTAGE_RISK_MAX_LEVERAGE: '1', MIDAS_VANTAGE_RISK_MAX_DATA_AGE_MS: '5000',
    MIDAS_VANTAGE_RISK_MAX_SPREAD_BPS: '25', MIDAS_VANTAGE_RISK_MAX_SLIPPAGE_BPS: '20' };
  const result = await executeLiveIntent({ intent,
    risk: { ...admission.risk, limits: { ...admission.risk.limits, maxOrderNotional: 150 } },
    ledger: { prepare, mark: vi.fn() }, adapter: { submit, reconcile: vi.fn() }, environment });
  expect(result.reason).toBe('MAX_ORDER_NOTIONAL_EXCEEDED');
  expect(prepare).not.toHaveBeenCalled(); expect(submit).not.toHaveBeenCalled();
});

it('preserves reducing close behavior without applying opening notional or slippage caps', async () => {
  const intent = intentFor({ operation: 'close', closeMode: 'full', providerPositionId: 'position-1', side: 'sell',
    quantity: .02, expectedPrice: 65, stopLoss: 0, takeProfit: 0 });
  const { risk } = await loadServerLiveAdmission('owner', intent);
  expect(() => assertLiveRisk(intent, { ...risk, positionSignedQuantity: .02, providerPositionId: 'position-1' })).not.toThrow();
  expect(fetchMock).not.toHaveBeenCalled();
});
