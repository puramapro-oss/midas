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
import { provenCashOwnFunds } from './reference-capital-gate';
import { assertLiveRisk } from './risk';
import { loadServerLiveAdmission } from './server-admission';
import type { LiveExecutionIntent, RiskContext } from './types';

const request = { provider: 'metaapi' as const, symbol: 'LTCUSD', side: 'buy' as const,
  quantity: 0.01, expectedPrice: 60, stopLoss: 59, takeProfit: 62 };
const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockReset();
  mocks.account.mockReset();
  mocks.quote.mockReset();
  mocks.specification.mockReset();
  mocks.root.mockReset();
});
afterEach(() => { vi.unstubAllGlobals(); });

it('refuses MetaApi admission before credentials, database, or provider calls', async () => {
  await expect(loadServerLiveAdmission('owner', request)).rejects.toThrow('METAAPI_OPERATIONAL_PATH_RETIRED');
  expect(mocks.root).not.toHaveBeenCalled();
  expect(mocks.account).not.toHaveBeenCalled();
  expect(mocks.quote).not.toHaveBeenCalled();
  expect(mocks.specification).not.toHaveBeenCalled();
  expect(fetchMock).not.toHaveBeenCalled();
});

function intent(change: Partial<LiveExecutionIntent> = {}): LiveExecutionIntent {
  return { ...request, ownerId: 'owner', credentialOwnerId: 'owner', idempotencyKey: 'simulation-control',
    type: 'market', ...change };
}

function risk(change: Partial<RiskContext> = {}): RiskContext {
  return {
    now: 10_000, marketObservedAt: 9_900, referencePrice: 60.01, killSwitch: 'clear', killSwitchObservedAt: 9_900,
    tradingPermission: 'enabled', userEmergencyStop: false, withdrawalsEnabled: false, credentialProvider: 'metaapi',
    quantityMultiplier: 1, positionSignedQuantity: 0, currentExposure: 0, dailyLoss: 0, openPositions: 0,
    observedSpreadBps: 1, estimatedSlippageBps: 1,
    limits: { maxOrderNotional: 100, maxExposure: 200, maxDailyLoss: 20, maxOpenPositions: 3, maxLeverage: 1,
      maxDataAgeMs: 5_000, maxSpreadBps: 25, maxSlippageBps: 20 },
    ownFunds: provenCashOwnFunds(10_000, '10000000', '0'), siblingBooks: [], ...change,
  };
}

it('keeps the server notional ceiling on a historical MetaApi-shaped intent', () => {
  expect(() => assertLiveRisk(intent({ quantity: 0.02 }), risk({ limits: { ...risk().limits, maxOrderNotional: 1 } })))
    .toThrow('MAX_ORDER_NOTIONAL_EXCEEDED');
});

it('fails an opening closed without proven own funds or an explicit sibling book', () => {
  expect(() => assertLiveRisk(intent(), risk({ ownFunds: undefined }))).toThrow('REFERENCE_CAPITAL_UNAVAILABLE');
  expect(() => assertLiveRisk(intent(), risk({ siblingBooks: undefined }))).toThrow('CROSS_ACCOUNT_BOOK_UNPROVEN');
});

it('rejects an opening above one percent of equity minus credit', () => {
  expect(() => assertLiveRisk(intent({ quantity: 0.02 }), risk({
    ownFunds: provenCashOwnFunds(10_000, '100', '0') }))).toThrow('POSITION_RISK_CAP');
});

it('accepts a small opening when own funds and an empty sibling book are proven', () => {
  expect(() => assertLiveRisk(intent(), risk())).not.toThrow();
});

it('still accepts a reducing close without own-funds proof', () => {
  expect(() => assertLiveRisk(intent({ operation: 'close', closeMode: 'full', side: 'sell', quantity: 0.02,
    providerPositionId: 'position-1', stopLoss: 0, takeProfit: 0 }),
  risk({ ownFunds: undefined, siblingBooks: undefined, positionSignedQuantity: 0.02, providerPositionId: 'position-1' })))
    .not.toThrow();
});
