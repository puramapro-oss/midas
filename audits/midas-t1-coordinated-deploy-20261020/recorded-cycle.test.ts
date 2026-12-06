// Isolated simulation. All identities, permissions, receipts and RPC storage are synthetic.
// The only provider data used is the recorded public ETHUSD quote/specification.
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MetaApiExecutionAdapter } from '../../src/lib/live-execution/adapters';
import { PostgresLiveExecutionLedger } from '../../src/lib/live-execution/postgres-ledger';
import { executeAuthorizedLiveIntent, type LiveAdmission } from '../../src/lib/live-execution/service';
import { assertMetaApiOpeningProtection } from '../../src/lib/live-execution/metaapi-protection';
import type { LiveExecutionIntent, LiveExecutionRecord, ProviderReceipt } from '../../src/lib/live-execution/types';
import recorded from './runtime-probe.json';

const market = recorded.metaapi;
const now = Date.parse(market.quote.time) + market.quote.age_at_read_ms;
const quantity = market.specification.minVolume;
const environment = {
  LIVE_TRADING_ENABLED: 'true', MIDAS_D2_DECISION: 'LIVE_APPROVED', NIYAMA_LIVE_EXECUTION: 'APPROVED',
  LIVE_TRADING_APPROVAL_REF: 'fixture:only:qualification', MIDAS_LIVE_CONSENT_VERSION: 'fixture-v1',
  MIDAS_PERSONAL_OWNER_ID: 'isolated-owner',
  MIDAS_VANTAGE_RISK_MAX_ORDER_NOTIONAL: '100', MIDAS_VANTAGE_RISK_MAX_EXPOSURE: '500',
  MIDAS_VANTAGE_RISK_MAX_DAILY_LOSS: '25', MIDAS_VANTAGE_RISK_MAX_OPEN_POSITIONS: '3',
  MIDAS_VANTAGE_RISK_MAX_LEVERAGE: '1', MIDAS_VANTAGE_RISK_MAX_DATA_AGE_MS: '5000',
  MIDAS_VANTAGE_RISK_MAX_SPREAD_BPS: '25', MIDAS_VANTAGE_RISK_MAX_SLIPPAGE_BPS: '20',
};
const request = {
  idempotencyKey: 'isolated-open-0001', provider: 'metaapi' as const, symbol: 'ETHUSD',
  side: 'buy' as const, type: 'market' as const, quantity, expectedPrice: market.quote.ask,
  stopLoss: Math.floor((market.quote.bid - 10) * 100) / 100,
  takeProfit: Math.ceil((market.quote.ask + 20) * 100) / 100,
  operation: 'open' as const,
};

function fileRpc(file: string) {
  return { async rpc(name: string, args: Record<string, unknown>) {
    const records = JSON.parse(readFileSync(file, 'utf8')) as Record<string, LiveExecutionRecord>;
    const key = String(args.p_durable_key);
    if (name === 'prepare_live_execution_intent_guarded') {
      const existing = records[key];
      if (existing) return { data: { inserted: false, record: existing }, error: null };
      const record: LiveExecutionRecord = { intent: args.p_intent as LiveExecutionIntent, state: 'prepared', updatedAt: now };
      records[key] = record;
      writeFileSync(file, JSON.stringify(records), { mode: 0o600, flush: true });
      return { data: { inserted: true, record }, error: null };
    }
    if (name !== 'mark_live_execution_intent' || !records[key]) throw new Error('INVALID_FIXTURE_RPC');
    const previous = records[key];
    const receipt = args.p_receipt as ProviderReceipt | null;
    records[key] = { ...previous, state: args.p_state as LiveExecutionRecord['state'], updatedAt: now,
      ...(receipt ? { receipt, providerOrderId: receipt.providerOrderId ?? previous.providerOrderId } : {}) };
    writeFileSync(file, JSON.stringify(records), { mode: 0o600, flush: true });
    return { data: records[key], error: null };
  } };
}

function setup() {
  const directory = mkdtempSync(join(tmpdir(), 'midas-isolated-cycle-'));
  const file = join(directory, 'synthetic-ledger.json');
  writeFileSync(file, '{}', { mode: 0o600 });
  const trade = vi.fn();
  const readOrder = vi.fn();
  const adapter = new MetaApiExecutionAdapter({ trade, readOrder });
  const ledger = new PostgresLiveExecutionLedger(fileRpc(file), null, '1');
  const admission: LiveAdmission = {
    ownerId: 'isolated-owner', credentialOwnerId: 'isolated-owner', credentialSource: 'system',
    provider: 'metaapi', authorizationStatus: 'approved', consentVersion: 'fixture-v1',
    subscriptionActive: false, legalAccepted: true, connectionState: 'verified_live', permissions: ['read', 'trade'],
    risk: { now, marketObservedAt: Date.parse(market.quote.time), referencePrice: market.quote.ask, killSwitch: 'clear', killSwitchObservedAt: now,
      tradingPermission: 'enabled', userEmergencyStop: false, withdrawalsEnabled: false,
      credentialProvider: 'metaapi', quantityMultiplier: market.specification.contractSize,
      positionSignedQuantity: 0, currentExposure: 0, dailyLoss: 0, openPositions: 0,
      observedSpreadBps: market.spread_bps, estimatedSlippageBps: market.spread_bps / 2,
      limits: { maxOrderNotional: 100, maxExposure: 500, maxDailyLoss: 25, maxOpenPositions: 3,
        maxLeverage: 1, maxDataAgeMs: 5000, maxSpreadBps: 25, maxSlippageBps: 20 } },
    ledger, adapter,
  };
  return { file, trade, readOrder, admission };
}

const filled = (orderId: string) => ({ orderId, positionId: 'fixture-position', stringCode: 'TRADE_RETCODE_DONE',
  filledVolume: quantity, openPrice: market.quote.ask, commission: -0.01, time: now });
beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(now);
  vi.stubGlobal('fetch', vi.fn(() => { throw new Error('NETWORK_FORBIDDEN_IN_SIMULATION'); }));
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('qualifies recorded broker SL/TP constraints, partial fill, restart, idempotence and reducing close', async () => {
  const fixture = setup();
  expect(() => assertMetaApiOpeningProtection(request, market.specification, market.quote)).not.toThrow();
  fixture.trade.mockResolvedValueOnce({ ...filled('fixture-open'), stringCode: 'TRADE_RETCODE_DONE_PARTIAL', filledVolume: quantity / 2 });
  fixture.readOrder.mockRejectedValueOnce(new Error('synthetic network loss')).mockResolvedValueOnce(filled('fixture-open'));
  const execute = (value: unknown) => executeAuthorizedLiveIntent({ ownerId: 'isolated-owner', request: value,
    environment, dependencies: { loadAdmission: async () => fixture.admission } });
  expect(await execute(request)).toMatchObject({ state: 'unknown', reason: 'RECONCILIATION_UNAVAILABLE' });
  expect(fixture.trade).toHaveBeenCalledTimes(1);
  fixture.admission.ledger = new PostgresLiveExecutionLedger(fileRpc(fixture.file), null, '1');
  expect(await execute(request)).toMatchObject({ state: 'confirmed', replayed: true });
  expect(await execute(request)).toMatchObject({ state: 'confirmed', replayed: true });
  expect(fixture.trade).toHaveBeenCalledTimes(1);
  fixture.admission.risk = { ...fixture.admission.risk, positionSignedQuantity: quantity,
    currentExposure: market.min_notional_usd, openPositions: 1 };
  fixture.trade.mockResolvedValueOnce(filled('fixture-close'));
  const close = { ...request, idempotencyKey: 'isolated-close-0001', side: 'sell', operation: 'close',
    closeMode: 'full', providerPositionId: 'fixture-position', stopLoss: 0, takeProfit: 0 };
  expect(await execute(close)).toMatchObject({ state: 'rejected', reason: 'POSITION_ID_MISMATCH' });
  expect(fixture.trade).toHaveBeenCalledTimes(1);
  fixture.admission.risk.providerPositionId = 'fixture-position';
  expect(await execute(close)).toMatchObject({ state: 'confirmed' });
  expect(await execute(close)).toMatchObject({ state: 'confirmed', replayed: true });
  expect(fixture.trade).toHaveBeenCalledTimes(2);
  expect(fixture.trade).toHaveBeenLastCalledWith({ actionType: 'POSITION_CLOSE_ID',
    positionId: 'fixture-position', comment: 'isolated-close-0001' });
  expect(fetch).not.toHaveBeenCalled();
});

it('cancellation rereads a racing partial fill and does not invent a zero exposure', async () => {
  const fixture = setup();
  const intent = { ...request, ownerId: 'isolated-owner', credentialOwnerId: 'isolated-owner' };
  fixture.trade.mockRejectedValueOnce(new Error('synthetic timeout'));
  fixture.readOrder.mockResolvedValueOnce({ ...filled('fixture-order'), state: 'ORDER_STATE_CANCELED',
    stringCode: undefined, filledVolume: quantity / 2 });
  const receipt = await fixture.admission.adapter.cancel!({
    intent, state: 'submitted', providerOrderId: 'fixture-order', updatedAt: now });
  expect(receipt).toMatchObject({ status: 'canceled', filledQuantity: quantity / 2, providerOrderId: 'fixture-order' });
  expect(fixture.readOrder).toHaveBeenCalledWith('fixture-order');
  expect(fetch).not.toHaveBeenCalled();
});

it.each([
  ['emergency stop', { userEmergencyStop: true }, 'USER_EMERGENCY_STOP_ACTIVE'],
  ['stale quote', { marketObservedAt: now - 5001 }, 'MARKET_DATA_STALE'],
  ['spread', { observedSpreadBps: 25.01 }, 'MAX_SPREAD_EXCEEDED'],
] as const)('refuses %s before any synthetic provider submission', async (_name, change, reason) => {
  const fixture = setup();
  fixture.admission.risk = { ...fixture.admission.risk, ...change };
  const result = await executeAuthorizedLiveIntent({ ownerId: 'isolated-owner', request, environment,
    dependencies: { loadAdmission: async () => fixture.admission } });
  expect(result).toMatchObject({ state: 'rejected', reason });
  expect(fixture.trade).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});

it('keeps the production disabled policy ahead of identity, credentials and provider access', async () => {
  const loadAdmission = vi.fn();
  expect(await executeAuthorizedLiveIntent({ ownerId: 'isolated-owner', request,
    environment: { ...environment, LIVE_TRADING_ENABLED: 'false', MIDAS_D2_DECISION: 'A', NIYAMA_LIVE_EXECUTION: 'DENIED' },
    dependencies: { loadAdmission } })).toMatchObject({ state: 'rejected', reason: 'LIVE_TRADING_DISABLED' });
  expect(loadAdmission).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});
