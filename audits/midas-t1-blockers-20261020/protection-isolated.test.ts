import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { assertMetaApiOpeningProtection, type MetaApiProtectionSpecification } from '../../src/lib/live-execution/metaapi-protection';
import { createMetaApiTradeTransport } from '../../src/lib/live-execution/provider-transports';
import { MetaApiExecutionAdapter } from '../../src/lib/live-execution/adapters';
import { executeAuthorizedLiveIntent } from '../../src/lib/live-execution/service';
import { assertLiveRisk } from '../../src/lib/live-execution/risk';
import type { LiveExecutionIntent, RiskContext } from '../../src/lib/live-execution/types';

// Historical public fields only: the test does not make them fresh market data.
const lines = readFileSync(new URL('../midas-t1-metaapi-catalog-20261020/catalog-final-trace.jsonl', import.meta.url), 'utf8');
const snapshot = lines.trim().split('\n').map(line => JSON.parse(line)).find(row => row.event === 'final_candidate') as {
  specification: MetaApiProtectionSpecification; bid: number; ask: number;
  observed_at: string; quote_age_ms: number; spread_bps: number;
};
const intent: LiveExecutionIntent = {
  ownerId: 'isolated-fixture', credentialOwnerId: 'isolated-fixture',
  idempotencyKey: 'isolated-demo-preview', provider: 'metaapi', symbol: 'ETHUSD',
  side: 'buy', type: 'market', operation: 'open', quantity: .01, expectedPrice: snapshot.ask,
  stopLoss: 2390, takeProfit: 2400,
};
const risk: RiskContext = {
  now: Date.parse(snapshot.observed_at), marketObservedAt: Date.parse(snapshot.observed_at) - snapshot.quote_age_ms, referencePrice: snapshot.ask,
  killSwitch: 'clear', killSwitchObservedAt: Date.parse(snapshot.observed_at),
  tradingPermission: 'enabled', userEmergencyStop: false, withdrawalsEnabled: false, credentialProvider: 'metaapi',
  quantityMultiplier: 1, positionSignedQuantity: 0, currentExposure: 0, dailyLoss: 0, openPositions: 0,
  observedSpreadBps: snapshot.spread_bps, estimatedSlippageBps: snapshot.spread_bps / 2,
  limits: { maxOrderNotional: 100, maxExposure: 500, maxDailyLoss: 25, maxOpenPositions: 3,
    maxLeverage: 1, maxDataAgeMs: 5000, maxSpreadBps: 25, maxSlippageBps: 20 },
};
const forbiddenNetwork = vi.fn(() => { throw new Error('ISOLATED_TEST_NETWORK_FORBIDDEN'); });
beforeEach(() => { forbiddenNetwork.mockClear(); vi.stubGlobal('fetch', forbiddenNetwork); });
afterEach(() => { expect(forbiddenNetwork).not.toHaveBeenCalled(); vi.unstubAllGlobals(); });

it.each(['buy', 'sell'] as const)('preserves both explicit %s protections from broker validation through the wire fixture', async side => {
  const request = { ...intent, side, ...(side === 'sell' ? {
    expectedPrice: snapshot.bid, stopLoss: 2400, takeProfit: 2390,
  } : {}) };
  assertMetaApiOpeningProtection(request, snapshot.specification, snapshot);
  assertLiveRisk(request, risk);
  const fixtureFetch = vi.fn<typeof fetch>(async () => Response.json({ orderId: 'fixture-only', stringCode: 'TRADE_RETCODE_PLACED' }));
  const adapter = new MetaApiExecutionAdapter(createMetaApiTradeTransport({
    token: 'SYNTHETIC_ONLY', accountId: 'isolated-demo-fixture', region: 'london', fetchImpl: fixtureFetch,
  }));
  await adapter.submit(request);
  expect(fixtureFetch).toHaveBeenCalledOnce();
  const [url, options] = fixtureFetch.mock.calls[0];
  expect(String(url)).toContain('/accounts/isolated-demo-fixture/trade');
  expect(JSON.parse(String(options?.body))).toMatchObject({
    actionType: `ORDER_TYPE_${side.toUpperCase()}`, symbol: 'ETHUSD', volume: .01,
    stopLoss: request.stopLoss, takeProfit: request.takeProfit,
  });
});

it('validates a protected limit against the historical broker grid without rounding', () => {
  const request = { ...intent, type: 'limit' as const, limitPrice: 2391 };
  assertMetaApiOpeningProtection(request, snapshot.specification, snapshot);
  expect(() => assertMetaApiOpeningProtection({ ...request, stopLoss: 2390.005 },
    snapshot.specification, snapshot)).toThrow('METAAPI_PROTECTION_TICK_INVALID');
});

it.each([2391.79, 2395])('rejects an invalid stop %s before constructing any transport', stopLoss => {
  expect(() => assertMetaApiOpeningProtection({ ...intent, stopLoss }, snapshot.specification, snapshot))
    .toThrow('METAAPI_PROTECTION_DISTANCE_INVALID');
});

it('does not promote a historical catalogue quote to a fresh decision', () => {
  expect(() => assertLiveRisk(intent, { ...risk, now: risk.now + 6000, killSwitchObservedAt: risk.now + 6000 }))
    .toThrow('MARKET_DATA_STALE');
});

it('retains the real production disabled gate despite acceptable broker SL/TP', async () => {
  const loadAdmission = vi.fn();
  const result = await executeAuthorizedLiveIntent({
    ownerId: intent.ownerId, request: intent, dependencies: { loadAdmission },
    environment: { LIVE_TRADING_ENABLED: 'false', MIDAS_D2_DECISION: 'A', NIYAMA_LIVE_EXECUTION: 'DENIED' },
  });
  expect(result.reason).toBe('LIVE_TRADING_DISABLED');
  expect(loadAdmission).not.toHaveBeenCalled();
});

it('keeps the approved notional and emergency-stop controls independent of SL/TP', () => {
  assertMetaApiOpeningProtection(intent, snapshot.specification, snapshot);
  expect(() => assertLiveRisk({ ...intent, quantity: .05 }, risk)).toThrow('MAX_ORDER_NOTIONAL_EXCEEDED');
  expect(() => assertLiveRisk(intent, { ...risk, userEmergencyStop: true })).toThrow('USER_EMERGENCY_STOP_ACTIVE');
});
