import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Pool } from 'pg';
import type { ExecutionAccountScope, LiveExecutionIntent, RiskContext } from './types';
import { createAccountDemoRuntime, createMetaApiAccountDemoRuntime } from './account-demo-runtime';
import { provenCashOwnFunds } from './reference-capital-cash';

// Composition tests: database/transport are doubles. The actual risk kernel is
// retained; native durability and adapter HTTP contracts have separate tests.
const mock = vi.hoisted(() => ({ admission: vi.fn(), guard: vi.fn(), prepare: vi.fn(), mark: vi.fn(),
  modify: vi.fn(), submit: vi.fn(), reconcile: vi.fn(), ledgers: vi.fn(), adapters: vi.fn(), marketFactory: vi.fn(), readMarket: vi.fn() }));
vi.mock('./account-demo-market', () => ({ createMetaApiDemoMarketReader: (options: unknown) => {
  mock.marketFactory(options); return mock.readMarket;
} }));
vi.mock('./account-scope-postgres', () => ({ PostgresAccountDemoLedger: class {
  accountScope;
  constructor(...args: unknown[]) { this.accountScope = args[1]; mock.ledgers(...args); }
  admission = mock.admission; mutationGuard = mock.guard; prepare = mock.prepare; mark = mock.mark; modifyProtection = mock.modify;
} }));
vi.mock('./account-demo', () => ({ createIsolatedMetaApiDemoAdapter: (options: { scope: ExecutionAccountScope }) => {
  mock.adapters(options); return { accountScope: options.scope, submit: mock.submit, reconcile: mock.reconcile };
} }));

const scope: ExecutionAccountScope = { ownerId: 'owner-a', provider: 'metaapi', accountId: 'mt5-demo', environment: 'demo' };
const real = { ...scope, environment: 'real' as const, accountId: 'mt4-real' };
const intent: LiveExecutionIntent = { accountScope: scope, ownerId: scope.ownerId, credentialOwnerId: scope.ownerId,
  provider: 'metaapi', idempotencyKey: 'composition-open-01', symbol: 'ETHUSD', side: 'buy', type: 'market',
  quantity: 0.01, expectedPrice: 100, stopLoss: 90, takeProfit: 120 };
const limits = { maxOrderNotional: 100, maxExposure: 200, maxDailyLoss: 10, maxOpenPositions: 2,
  maxLeverage: 1, maxDataAgeMs: 1000, maxSpreadBps: 10, maxSlippageBps: 10 };
const market = { marketObservedAt: 9999, referencePrice: 100, tradingPermission: 'enabled' as const, withdrawalsEnabled: false,
  quantityMultiplier: 1, observedSpreadBps: 1, estimatedSlippageBps: 1 };
const risk: RiskContext = { ...market, accountScope: scope, now: 10000, killSwitchObservedAt: 10000,
  killSwitch: 'clear', userEmergencyStop: false, credentialProvider: 'metaapi', positionSignedQuantity: 0,
  currentExposure: 0, dailyLoss: 0, openPositions: 0, limits,
  ownFunds: provenCashOwnFunds(10000, '100000000', '0'), siblingBooks: [] };
const environment = { LIVE_TRADING_ENABLED: 'false', MIDAS_D2_DECISION: 'A', NIYAMA_LIVE_EXECUTION: 'DENIED' };
function setup() {
  const options = { pool: {} as Pool, scope: { ...scope }, environment: { ...environment }, now: () => 10000,
    readMarket: vi.fn().mockResolvedValue(market), connection: { token: 'synthetic-demo', realToken: 'synthetic-real',
      realAccountId: 'mt4-real', expectedLogin: 'synthetic-login', expectedServer: 'Vantage-Demo', region: 'new-york', maxGuardAgeMs: 1000 } };
  return { options, runtime: createAccountDemoRuntime(options) };
}
beforeEach(() => {
  vi.resetAllMocks();
  mock.admission.mockResolvedValue({ risk: structuredClone(risk), ceilings: limits,
    authorization: { accountScope: scope, reference: 'demo-ack-fixture', issuedAt: 9000, expiresAt: 20000, maxOpeningOrders: 1, maxVolume: 0.01 } });
  mock.prepare.mockImplementation(async (_key, value) => ({ inserted: true, record: { intent: value, state: 'prepared', updatedAt: 10000 } }));
  mock.submit.mockResolvedValue({ status: 'filled', providerOrderId: 'demo-order', providerPositionId: 'demo-position',
    clientOrderId: intent.idempotencyKey, filledQuantity: 0.01, averagePrice: 100, fees: 0.01, observedAt: 10000 });
});

describe('server-only account demo composition', () => {
  it('reuses the risk kernel and binds every dependency to the demo scope', async () => {
    const f = setup(); expect((await f.runtime.execute(intent)).state).toBe('confirmed');
    expect(mock.mark).toHaveBeenCalledWith(expect.stringContaining('metaapi:demo:mt5-demo'), 'confirmed', expect.any(Object));
    const adapter = mock.adapters.mock.calls[0][0];
    await adapter.readGuard(intent); expect(mock.guard).toHaveBeenCalledWith(intent);
    expect(mock.ledgers.mock.calls[0].slice(1, 4)).toEqual([scope, market, environment]);
    expect(f.options.environment).toEqual(environment);
  });
  it('keeps global stop priority and makes no broker call when armed', async () => {
    mock.admission.mockResolvedValue({ ...(await mock.admission()), risk: { ...risk, killSwitch: 'armed' } });
    expect((await setup().runtime.execute(intent)).reason).toBe('KILL_SWITCH_NOT_CLEAR');
    expect(mock.prepare).not.toHaveBeenCalled(); expect(mock.submit).not.toHaveBeenCalled();
  });
  it('rejects real, foreign and unscoped requests before market/database/provider I/O', async () => {
    const f = setup();
    for (const accountScope of [real, { ...scope, ownerId: 'foreign' }, undefined]) {
      await expect(f.runtime.execute({ ...intent, accountScope })).rejects.toThrow('EXECUTION_ACCOUNT_MISMATCH');
      await expect(f.runtime.modifyProtection({ ...intent, accountScope })).rejects.toThrow('EXECUTION_ACCOUNT_MISMATCH');
    }
    expect(f.options.readMarket).not.toHaveBeenCalled(); expect(mock.ledgers).not.toHaveBeenCalled();
    expect(() => createAccountDemoRuntime({ ...f.options, scope: real })).toThrow('MT5_DEMO_SCOPE_REQUIRED');
  });
  it('pins intent, credentials, scope and environment across awaits', async () => {
    const f = setup(); const value = structuredClone(intent);
    let release!: (value: typeof market) => void;
    f.options.readMarket.mockReturnValueOnce(new Promise(resolve => { release = resolve; }));
    const pending = f.runtime.execute(value);
    value.accountScope = real; value.symbol = 'OTHER'; f.options.scope.accountId = 'mt4-real';
    f.options.connection.token = 'synthetic-real'; f.options.environment.LIVE_TRADING_ENABLED = 'true';
    release(market); expect((await pending).state).toBe('confirmed');
    expect(mock.submit.mock.calls[0][0]).toEqual(intent);
    expect(mock.adapters.mock.calls[0][0]).toMatchObject({ scope, token: 'synthetic-demo' });
    expect(mock.ledgers.mock.calls[0][3]).toEqual(environment);
  });
  it.each([NaN, Infinity, -1, 10001])('rejects invalid/future market time %s before database access', async time => {
    const f = setup(); f.options.readMarket.mockResolvedValue({ ...market, marketObservedAt: time });
    await expect(f.runtime.execute(intent)).rejects.toThrow('MARKET_TIMESTAMP_INVALID');
    expect(mock.ledgers).not.toHaveBeenCalled(); expect(mock.submit).not.toHaveBeenCalled();
  });
  it('propagates market outage without fallback prices or provider submission', async () => {
    const f = setup(); f.options.readMarket.mockRejectedValue(new Error('MARKET_UNAVAILABLE'));
    await expect(f.runtime.execute(intent)).rejects.toThrow('MARKET_UNAVAILABLE');
    expect(mock.ledgers).not.toHaveBeenCalled(); expect(mock.submit).not.toHaveBeenCalled();
  });
  it('delegates protection modification to the durable demo command journal', async () => {
    const value = { ...intent, providerPositionId: 'demo-position', stopLoss: 95 };
    mock.modify.mockResolvedValue({ state: 'confirmed', replayed: false });
    expect(await setup().runtime.modifyProtection(value)).toEqual({ state: 'confirmed', replayed: false });
    expect(mock.modify).toHaveBeenCalledWith(value, expect.objectContaining({ accountScope: scope }));
  });
  it('passes detached intent and purpose without rewriting the durable payload', async () => {
    const f = setup(); f.options.readMarket.mockResolvedValue({ ...market, referencePrice: 100 });
    await f.runtime.execute(intent);
    expect(f.options.readMarket).toHaveBeenCalledWith('ETHUSD', scope, { intent, purpose: 'execute' });
    expect(mock.submit.mock.calls[0][0]).toEqual(intent);
    expect(intent.expectedPrice).toBe(100);
  });
  it('rejects an understated exposure before ledger access without changing the intent', async () => {
    const f = setup(); f.options.readMarket.mockResolvedValue({ ...market, referencePrice: 101 });
    await expect(f.runtime.execute(intent)).rejects.toThrow('MARKET_REFERENCE_PRICE_UNDERSTATED');
    expect(mock.ledgers).not.toHaveBeenCalled(); expect(intent.expectedPrice).toBe(100);
  });
  it.each([NaN, Infinity, 0, -1])('rejects invalid market valuation %s before ledger or transport', async referencePrice => {
    const f = setup(); f.options.readMarket.mockResolvedValue({ ...market, referencePrice });
    await expect(f.runtime.execute(intent)).rejects.toThrow('MARKET_REFERENCE_PRICE_INVALID');
    expect(mock.ledgers).not.toHaveBeenCalled(); expect(mock.submit).not.toHaveBeenCalled();
  });
  it('composes the bound market reader with the same demo credentials, limits and durable runtime', async () => {
    const f = setup(); const config = { symbols: ['ETHUSD'], maxAgeMs: 1000, maxSpreadBps: 10,
      maxSlippageBps: 10, minReadIntervalMs: 1000, minimumFreeMarginAfterOrder: 10 };
    mock.readMarket.mockResolvedValue({ ...market, referencePrice: 100 });
    const runtime = createMetaApiAccountDemoRuntime({ ...f.options, market: config });
    expect(mock.marketFactory).toHaveBeenCalledWith({ ...f.options.connection, ...config, scope });
    expect(mock.submit).not.toHaveBeenCalled(); // construction installs/schedules nothing
    expect((await runtime.execute(intent)).state).toBe('confirmed');
    expect(mock.readMarket).toHaveBeenCalledWith(intent.symbol, scope, { intent, purpose: 'execute' });
    expect(mock.adapters.mock.calls[0][0]).toMatchObject({ scope, token: 'synthetic-demo' });
  });
});
