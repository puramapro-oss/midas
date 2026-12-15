import { describe, expect, it, vi } from 'vitest';
import type { Pool } from 'pg';
import { PostgresAccountDemoLedger } from './account-scope-postgres';
import { accountBrokerIntent, accountLedgerKey } from './account-scope';
import { createIsolatedMetaApiDemoAdapter, type DemoAccountAuthorization, type AccountDemoAdapter } from './account-demo';
import { executeAccountDemoIntent, executeLiveIntent } from './engine';
import { provenCashOwnFunds } from './reference-capital-cash';
import type { ExecutionAccountScope, LiveExecutionAdapter, LiveExecutionIntent, LiveExecutionLedger, LiveExecutionRecord, RiskContext } from './types';

const scope: ExecutionAccountScope = { ownerId: 'owner-a', provider: 'metaapi', accountId: 'mt5-demo', environment: 'demo' };
const realScope: ExecutionAccountScope = { ...scope, accountId: 'mt4-real', environment: 'real' };
const intent: LiveExecutionIntent = { accountScope: scope, ownerId: scope.ownerId, credentialOwnerId: scope.ownerId,
  provider: 'metaapi', idempotencyKey: 'test-operation-01', symbol: 'ETHUSD', side: 'buy', type: 'market',
  quantity: 0.01, expectedPrice: 100, stopLoss: 90, takeProfit: 120 };
const limits = { maxOrderNotional: 100, maxExposure: 200, maxDailyLoss: 10, maxOpenPositions: 2,
  maxLeverage: 1, maxDataAgeMs: 1000, maxSpreadBps: 10, maxSlippageBps: 10 };
const risk: RiskContext = { accountScope: scope, now: 10000, marketObservedAt: 9999, referencePrice: 100, killSwitchObservedAt: 9999,
  killSwitch: 'clear', userEmergencyStop: false, tradingPermission: 'enabled', withdrawalsEnabled: false,
  credentialProvider: 'metaapi', quantityMultiplier: 1, positionSignedQuantity: 0, currentExposure: 0,
  dailyLoss: 0, openPositions: 0, observedSpreadBps: 1, estimatedSlippageBps: 1, limits,
  ownFunds: provenCashOwnFunds(10000, '100000000', '0'), siblingBooks: [] };
const authorization: DemoAccountAuthorization = { accountScope: scope, reference: 'demo-ack-01', issuedAt: 9000,
  expiresAt: 20000, maxOpeningOrders: 1, maxVolume: 0.01 };
const environment = { LIVE_TRADING_ENABLED: 'false', MIDAS_D2_DECISION: 'A', NIYAMA_LIVE_EXECUTION: 'DENIED' };
function fixtures() {
  const records = new Map<string, LiveExecutionRecord>();
  const ledger: LiveExecutionLedger = { accountScope: scope,
    prepare: vi.fn(async (key, value) => { const found = records.get(key); if (found) return { inserted: false, record: found };
      const record: LiveExecutionRecord = { intent: value, state: 'prepared', updatedAt: 10000 }; records.set(key, record);
      return { inserted: true, record }; }),
    mark: vi.fn(async (key, state, receipt) => { const old = records.get(key)!;
      const row = { ...old, state, receipt: receipt ?? old.receipt, providerOrderId: receipt?.providerOrderId ?? old.providerOrderId };
      records.set(key, row); return row; }) };
  const receipt = { status: 'filled' as const, providerOrderId: 'demo-order', providerPositionId: 'demo-position',
    clientOrderId: intent.idempotencyKey, filledQuantity: intent.quantity, averagePrice: 100, fees: 0.01, observedAt: 10000 };
  const adapter: LiveExecutionAdapter = { accountScope: scope, submit: vi.fn().mockResolvedValue(receipt), reconcile: vi.fn().mockResolvedValue(receipt) };
  return { intent, risk, ledger, adapter, authorization, environment, ceilings: limits, records };
}

describe('server account isolation', () => {
  it('namespaces both durable and broker keys by account, provider, environment and owner', () => {
    const variants = [scope, realScope, { ...scope, accountId: 'other-demo' }, { ...scope, provider: 'kraken' as const }, { ...scope, ownerId: 'owner-b' }];
    expect(new Set(variants.map(accountScope => accountLedgerKey({ ...intent, accountScope }))).size).toBe(5);
    expect(new Set(variants.map(accountScope => accountBrokerIntent({ ...intent, accountScope }).idempotencyKey)).size).toBe(5);
    expect(accountLedgerKey({ ...intent, accountScope: undefined })).toBe('owner-a:metaapi:test-operation-01');
  });
  it.each(['risk', 'ledger', 'adapter'] as const)('rejects a %s from the real account before writes or calls', async field => {
    const input = fixtures(); Object.assign(input, { [field]: { ...input[field], accountScope: realScope } });
    expect((await executeAccountDemoIntent(input)).reason).toBe('EXECUTION_ACCOUNT_MISMATCH');
    expect(input.ledger.prepare).not.toHaveBeenCalled(); expect(input.adapter.submit).not.toHaveBeenCalled();
  });
  it.each(['risk', 'ledger', 'adapter'] as const)('refuses missing account binding on %s', async field => {
    const input = fixtures(); Object.assign(input, { [field]: { ...input[field], accountScope: undefined } });
    expect((await executeAccountDemoIntent(input)).reason).toBe('EXECUTION_ACCOUNT_MISMATCH');
  });
  it.each([
    [{ killSwitch: 'armed' }, 'KILL_SWITCH_NOT_CLEAR'], [{ killSwitch: 'unavailable' }, 'KILL_SWITCH_NOT_CLEAR'],
    [{ userEmergencyStop: true }, 'USER_EMERGENCY_STOP_ACTIVE'], [{ marketObservedAt: 1 }, 'MARKET_DATA_STALE'],
    [{ dailyLoss: 10 }, 'MAX_DAILY_LOSS_REACHED'], [{ currentExposure: 200 }, 'MAX_EXPOSURE_EXCEEDED'],
    [{ tradingPermission: 'unknown' }, 'TRADING_PERMISSION_NOT_CONFIRMED'],
    [{ openPositions: 2 }, 'MAX_OPEN_POSITIONS_REACHED'], [{ withdrawalsEnabled: true }, 'WITHDRAWAL_PERMISSION_FORBIDDEN'],
  ])('preserves fail-closed risk gate %j', async (change, reason) => {
    const input = fixtures(); input.risk = { ...input.risk, ...change } as RiskContext;
    expect((await executeAccountDemoIntent(input)).reason).toBe(reason); expect(input.adapter.submit).not.toHaveBeenCalled();
  });
  it('requires independent demo authorization and never enables real flags', async () => {
    const input = fixtures(); const saved = { ...environment };
    expect((await executeAccountDemoIntent(input)).state).toBe('confirmed');
    expect(input.environment).toEqual(saved);
    expect((await executeLiveIntent(input)).reason).toBe('LIVE_TRADING_DISABLED');
    expect((await executeAccountDemoIntent({ ...input, authorization: { ...authorization, accountScope: realScope } })).reason).toBe('DEMO_EXECUTION_NOT_AUTHORIZED');
  });
  it.each([{ expiresAt: 10000 }, { issuedAt: 10001 }, { maxVolume: 0.001 }, { maxOpeningOrders: 2 }, { reference: '' }])('rejects unauthorized demo limits %j', async change => {
    const input = fixtures();
    expect((await executeAccountDemoIntent({ ...input, authorization: { ...authorization, ...change } as DemoAccountAuthorization })).reason).toBe('DEMO_EXECUTION_NOT_AUTHORIZED');
    expect(input.adapter.submit).not.toHaveBeenCalled();
  });
  it('applies the lower independent demo ceiling', async () => {
    expect((await executeAccountDemoIntent({ ...fixtures(), ceilings: { ...limits, maxOrderNotional: 0.5 } })).reason).toBe('MAX_ORDER_NOTIONAL_EXCEEDED');
  });
  it('keeps an unknown outcome without an order ID quarantined on retry', async () => {
    const input = fixtures(); vi.mocked(input.adapter.submit).mockRejectedValueOnce(new Error('network timeout'));
    expect((await executeAccountDemoIntent(input)).state).toBe('unknown');
    expect(await executeAccountDemoIntent(input)).toMatchObject({ state: 'unknown', replayed: true, reason: 'PROVIDER_ORDER_ID_UNRESOLVED' });
    expect(input.adapter.submit).toHaveBeenCalledTimes(1); expect(input.adapter.reconcile).not.toHaveBeenCalled();
  });
});

describe('demo-only credential transport', () => {
  const info = { type: 'ACCOUNT_TRADE_MODE_DEMO', platform: 'mt5', broker: 'Vantage', login: '123', server: 'Vantage-Demo', tradeAllowed: true, investorMode: false };
  function setup() {
    const fetchImpl = vi.fn().mockResolvedValue(new Response(JSON.stringify(info), { status: 200 }));
    const readGuard = vi.fn().mockResolvedValue({ globalHalt: false, accountEmergencyStop: false, authorizationValid: true, observedAt: 10000 });
    const options = { scope, token: 'synthetic-demo', realAccountId: 'mt4-real', realToken: 'synthetic-real', expectedLogin: '123',
      expectedServer: 'Vantage-Demo', region: 'new-york', readGuard, maxGuardAgeMs: 1000, now: () => 10000, fetchImpl };
    return { options, adapter: createIsolatedMetaApiDemoAdapter(options), fetchImpl, readGuard };
  }
  it.each([realScope, { ...scope, accountId: 'other-demo' }])('rejects foreign intents without any HTTP call', async accountScope => {
    const f = setup(); await expect(f.adapter.submit({ ...intent, accountScope })).rejects.toThrow('EXECUTION_ACCOUNT_MISMATCH');
    expect(f.fetchImpl).not.toHaveBeenCalled();
  });
  it.each([{ globalHalt: true }, { accountEmergencyStop: true }, { authorizationValid: false }, { observedAt: 1 }])('refuses mutations under %j', async change => {
    const f = setup(); f.readGuard.mockResolvedValue({ globalHalt: false, accountEmergencyStop: false, authorizationValid: true, observedAt: 10000, ...change });
    await expect(f.adapter.submit(intent)).rejects.toThrow('ACCOUNT_OR_GLOBAL_STOP_ACTIVE'); expect(f.fetchImpl).not.toHaveBeenCalled();
  });
  it.each([{ type: 'ACCOUNT_TRADE_MODE_REAL' }, { platform: 'mt4' }, { login: 'other' }, { tradeAllowed: false }, { investorMode: true }])('rejects changed broker identity %j', async change => {
    const f = setup(); f.fetchImpl.mockResolvedValue(new Response(JSON.stringify({ ...info, ...change }), { status: 200 }));
    await expect(f.adapter.submit(intent)).rejects.toThrow('DEMO_IDENTITY_OR_PERMISSION_CHANGED'); expect(f.fetchImpl).toHaveBeenCalledTimes(1);
  });
  it('rechecks the global stop after identity I/O', async () => {
    const f = setup(); f.readGuard.mockResolvedValueOnce({ globalHalt: false, accountEmergencyStop: false, authorizationValid: true, observedAt: 10000 })
      .mockResolvedValue({ globalHalt: true, accountEmergencyStop: false, authorizationValid: true, observedAt: 10000 });
    await expect(f.adapter.submit(intent)).rejects.toThrow('ACCOUNT_OR_GLOBAL_STOP_ACTIVE'); expect(f.fetchImpl).toHaveBeenCalledTimes(1);
  });
  it('uses only the demo account URL/token with native SL/TP; never retries mutation', async () => {
    const f = setup(); f.fetchImpl.mockResolvedValueOnce(new Response(JSON.stringify(info), { status: 200 })).mockRejectedValueOnce(new Error('network timeout'));
    await expect(f.adapter.submit(intent)).rejects.toThrow('network timeout'); expect(f.fetchImpl).toHaveBeenCalledTimes(2);
    for (const [url, init] of f.fetchImpl.mock.calls as unknown as [string, RequestInit][]) {
      expect(url).toContain('/accounts/mt5-demo/'); expect(url).not.toContain('mt4-real');
      expect(init.headers).toMatchObject({ 'auth-token': 'synthetic-demo' });
    }
    const request = JSON.parse((f.fetchImpl.mock.calls[1] as unknown as [string, RequestInit])[1].body as string);
    expect(request).toMatchObject({ stopLoss: 90, takeProfit: 120, volume: 0.01 });
  });
  it('refuses reusing the real credential', () => {
    const f = setup(); expect(() => createIsolatedMetaApiDemoAdapter({ ...f.options, token: 'synthetic-real' })).toThrow('DEMO_CREDENTIAL_ISOLATION_REQUIRED');
  });
  it('freezes its demo authority independently of a mutable caller configuration', async () => {
    const f = setup(); f.options.scope = realScope; f.options.token = 'synthetic-real';
    f.fetchImpl.mockResolvedValueOnce(new Response(JSON.stringify(info), { status: 200 })).mockRejectedValueOnce(new Error('timeout'));
    await expect(f.adapter.submit(intent)).rejects.toThrow('timeout');
    for (const [url, init] of f.fetchImpl.mock.calls as unknown as [string, RequestInit][]) {
      expect(url).toContain('/accounts/mt5-demo/'); expect(init.headers).toMatchObject({ 'auth-token': 'synthetic-demo' });
    }
  });
  function modificationSetup(change: Record<string, unknown> = {}) {
    const f = setup(); const position = { id: 'demo-position', symbol: 'ETHUSD', volume: 0.01,
      type: 'POSITION_TYPE_BUY', stopLoss: 90, takeProfit: 120 };
    const specification = { tradeMode: 'SYMBOL_TRADE_MODE_FULL', priceCalculationMode: 'SYMBOL_CALC_MODE_CFD',
      allowedOrderTypes: ['SYMBOL_ORDER_MARKET', 'SYMBOL_ORDER_SL', 'SYMBOL_ORDER_TP'],
      tickSize: 1, point: 1, stopsLevel: 1, freezeLevel: 1 };
    const quote = { bid: 100, ask: 101, time: new Date(10000).toISOString() };
    f.fetchImpl.mockImplementation(async (url: string) => {
      const body = url.endsWith('/account-information') ? info : url.endsWith('/specification') ? specification :
        url.endsWith('/current-price') ? { ...quote, ...change } : url.endsWith('/trade') ?
        { numericCode: 10009, stringCode: 'TRADE_RETCODE_DONE', positionId: 'demo-position' } :
        [{ ...position }];
      return new Response(JSON.stringify(body), { status: 200 });
    });
    const changeIntent = { ...intent, providerPositionId: 'demo-position', stopLoss: 95, idempotencyKey: 'change-protection-01' };
    return { ...f, changeIntent, position, quote, specification };
  }
  it.each([{ stopLoss: 89 }, { providerPositionId: 'foreign-position' }, { quantity: 0.02 }])('refuses unsafe position modification %j', async change => {
    const f = modificationSetup(); await expect(f.adapter.modifyProtection({ ...f.changeIntent, ...change })).rejects.toThrow('POSITION_PROTECTION_MISMATCH');
    expect(f.fetchImpl.mock.calls.every(([url]) => !String(url).endsWith('/trade'))).toBe(true);
  });
  it.each([{ time: new Date(1).toISOString() }, { time: new Date(10001).toISOString() }])('rejects stale or future modification quotes %j', async quote => {
    const f = modificationSetup(quote); await expect(f.adapter.modifyProtection(f.changeIntent)).rejects.toThrow('MARKET_DATA_STALE');
    expect(f.fetchImpl.mock.calls.every(([url]) => !String(url).endsWith('/trade'))).toBe(true);
  });
  it('requires observed native protection after a successful modification response', async () => {
    const f = modificationSetup(); await expect(f.adapter.modifyProtection(f.changeIntent)).rejects.toThrow('PROTECTION_OUTCOME_UNKNOWN');
    expect(f.fetchImpl.mock.calls.filter(([url]) => String(url).endsWith('/trade'))).toHaveLength(1);
  });
  it('confirms tightened native stops from a separate post-mutation observation', async () => {
    const f = modificationSetup(); let modified = false;
    f.fetchImpl.mockImplementation(async (url: string) => {
      const body = url.endsWith('/account-information') ? info : url.endsWith('/specification') ? f.specification :
        url.endsWith('/current-price') ? f.quote : url.endsWith('/trade') ?
          (modified = true, { numericCode: 10009, stringCode: 'TRADE_RETCODE_DONE', positionId: 'demo-position' }) :
        [{ ...f.position, stopLoss: modified ? 95 : 90 }];
      return new Response(JSON.stringify(body), { status: 200 });
    });
    await expect(f.adapter.modifyProtection(f.changeIntent)).resolves.toEqual({ positionId: 'demo-position', stopLoss: 95, takeProfit: 120 });
    expect(f.fetchImpl.mock.calls.filter(([url]) => String(url).endsWith('/trade'))).toHaveLength(1);
  });

});

// Synthetic SQL-client contract tests; these do not qualify a PostgreSQL runtime.
describe('raw demo risk before numeric coercion', () => {
  const invalid = Object.keys(limits).flatMap(field => [undefined, null, NaN, Infinity, -Infinity, -1, '1000', false, '']
    .map(value => ({ field, value })));
  function sqlFixture(rawLimits = limits, mode: 'prepare' | 'prepared' | 'modify' | 'modifyPrepare' = 'prepare', ceiling = limits, replay?: 'prepared' | 'unknown') {
    const command = { ...intent, providerPositionId: 'demo-position' };
    const query = vi.fn(async (sql: string) => {
      const rows = replay && /SELECT \* FROM midas.demo_execution_(intents|commands)[\s\S]*durable_key=\$4/u.test(sql) ?
        [{ intent: mode === 'modifyPrepare' ? command : intent, state: replay, receipt: null, multiplier: 1, updated_at: new Date(10000) }] :
        sql.includes('SELECT * FROM midas.demo_execution_accounts') ? [{ emergency_stop: false,
        limits: rawLimits, ceilings: ceiling, execution_authorization: authorization, opening_count: 0, revision: '1' }] :
        sql.includes('SELECT trading_halted') ? [{ trading_halted: false }] :
        sql.includes('SELECT * FROM midas.demo_execution_positions') && mode.startsWith('modify') ? [{ symbol: intent.symbol,
          position_id: 'demo-position', quantity: intent.quantity, entry_price: 100, multiplier: 1 }] :
        sql.includes("state IN ('prepared','submitted','unknown')") && mode === 'prepared' ?
          [{ intent, state: 'prepared', receipt: null, multiplier: 1, updated_at: new Date(10000) }] :
        sql.includes('SELECT state,intent FROM midas.demo_execution_commands') && mode === 'modify' ?
          [{ intent: command, state: 'prepared' }] : [];
      return { rows, rowCount: rows.length };
    });
    const release = vi.fn(); const pool = { connect: vi.fn().mockResolvedValue({ query, release }) } as unknown as Pool;
    return { ledger: new PostgresAccountDemoLedger(pool, scope, risk, environment, () => 10000), query, release,
      order: mode.startsWith('modify') ? command : intent,
      adapter: { accountScope: scope, submit: vi.fn(), reconcile: vi.fn(), modifyProtection: vi.fn().mockResolvedValue({}) } as AccountDemoAdapter };
  }
  it.each(invalid)('rejects raw demo limit $field=$value before ledger/provider access', async ({ field, value }) => {
    const input = fixtures(); input.risk = { ...risk, limits: { ...limits, [field]: value } } as unknown as RiskContext;
    expect(await executeAccountDemoIntent(input)).toEqual({ state: 'rejected', replayed: false, reason: 'INVALID_RISK_INPUT' });
    expect(input.ledger.prepare).not.toHaveBeenCalled(); expect(input.adapter.submit).not.toHaveBeenCalled();
  });
  it.each(invalid.flatMap(sample => (['prepare', 'prepared', 'modify', 'modifyPrepare'] as const).map(mode => ({ ...sample, mode }))))
    ('rejects raw persisted limit $field=$value in $mode before writes/calls', async ({ field, value, mode }) => {
      const f = sqlFixture({ ...limits, [field]: value } as RiskContext['limits'], mode);
      if (mode === 'prepare') await expect(f.ledger.prepare(accountLedgerKey(intent), intent)).rejects.toThrow('INVALID_RISK_INPUT');
      else if (mode === 'modifyPrepare') await expect(f.ledger.modifyProtection(f.order, f.adapter)).rejects.toThrow('INVALID_RISK_INPUT');
      else expect(await f.ledger.mutationGuard(f.order)).toMatchObject({ authorizationValid: false });
      expect(f.query.mock.calls.some(([sql]) => /^(INSERT|UPDATE|DELETE) /u.test(sql))).toBe(false);
      expect(f.adapter.modifyProtection).not.toHaveBeenCalled(); expect(f.release).toHaveBeenCalledOnce();
    });
  it.each(['prepare', 'prepared', 'modify', 'modifyPrepare'] as const)('applies the current capital contract to a synthetic %s path', async mode => {
    const f = sqlFixture(limits, mode);
    // The demo journal still has no own-funds columns. An opening stays refused.
    // Protection changes do not pass through that opening cap.
    if (mode === 'prepare') await expect(f.ledger.prepare(accountLedgerKey(intent), intent)).rejects.toThrow('REFERENCE_CAPITAL_UNAVAILABLE');
    else if (mode === 'modifyPrepare') await expect(f.ledger.modifyProtection(f.order, f.adapter)).resolves.toMatchObject({ state: 'confirmed' });
    else if (mode === 'prepared') expect(await f.ledger.mutationGuard(f.order)).toMatchObject({ authorizationValid: false });
    else expect(await f.ledger.mutationGuard(f.order)).toMatchObject({ authorizationValid: true });
    expect(f.query.mock.calls.some(([sql]) => /^INSERT /u.test(sql))).toBe(mode === 'modifyPrepare');
    expect(f.release).toHaveBeenCalledTimes(mode === 'modifyPrepare' ? 2 : 1);
  });
  it.each((['prepare', 'modifyPrepare'] as const).flatMap(mode => (['prepared', 'unknown'] as const).map(replay => ({ mode, replay }))))
    ('replays $mode/$replay without writes when opening capacity is zero', async ({ mode, replay }) => {
      const f = sqlFixture({ ...limits, maxDailyLoss: 0, maxExposure: 0, maxOpenPositions: 0 }, mode, limits, replay);
      if (mode === 'prepare') await expect(f.ledger.prepare(accountLedgerKey(intent), intent)).resolves.toMatchObject({ inserted: false, record: { state: replay } });
      else await expect(f.ledger.modifyProtection(f.order, f.adapter)).resolves.toEqual({ state: replay, replayed: true });
      expect(f.query.mock.calls.some(([sql]) => /^(INSERT|UPDATE|DELETE) /u.test(sql))).toBe(false);
      expect(f.adapter.modifyProtection).not.toHaveBeenCalled(); expect(f.release).toHaveBeenCalledOnce();
    });
  it('does not discard an unexpected account limit while clamping', async () => {
    const input = fixtures(); input.risk = { ...risk, limits: { ...limits, unrelated: 1 } } as RiskContext;
    expect((await executeAccountDemoIntent(input)).reason).toBe('INVALID_RISK_INPUT');
    expect(input.ledger.prepare).not.toHaveBeenCalled(); expect(input.adapter.submit).not.toHaveBeenCalled();
  });
  it('enforces a lower finite SQL ceiling without replacing the account limits', async () => {
    const f = sqlFixture(limits, 'prepare', { ...limits, maxOrderNotional: 0.5 });
    await expect(f.ledger.prepare(accountLedgerKey(intent), intent)).rejects.toThrow('MAX_ORDER_NOTIONAL_EXCEEDED');
    expect(f.query.mock.calls.some(([sql]) => /^(INSERT|UPDATE|DELETE) /u.test(sql))).toBe(false);
  });
  it('refuses an omitted ceiling hidden behind an unrelated eighth field', async () => {
    const ceiling = { ...limits, unrelated: 100 } as Partial<typeof limits>;
    delete ceiling.maxDailyLoss;
    const input = { ...fixtures(), ceilings: ceiling as typeof limits };
    expect((await executeAccountDemoIntent(input)).state).toBe('rejected'); expect(input.ledger.prepare).not.toHaveBeenCalled();
    const f = sqlFixture(limits, 'modify', ceiling as typeof limits);
    expect(await f.ledger.mutationGuard(f.order)).toMatchObject({ authorizationValid: false });
  });
});
