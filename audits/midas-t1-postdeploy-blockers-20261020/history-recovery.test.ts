import { afterEach, expect, it, vi } from 'vitest';
import { executeLiveIntent } from '../../src/lib/live-execution/engine';
import { MetaApiExecutionAdapter } from '../../src/lib/live-execution/adapters';
import { createMetaApiTradeTransport } from '../../src/lib/live-execution/provider-transports';
import type { LiveExecutionIntent, LiveExecutionLedger, LiveExecutionRecord, RiskContext } from '../../src/lib/live-execution/types';

afterEach(() => vi.restoreAllMocks());

it('recovers incomplete provider history without another submission or duplicate accounting', async () => {
  // Synthetic arguments only: no process.env mutation, production ledger,
  // credentials, account or financial authorization is read or changed.
  const outbound = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('NETWORK_FORBIDDEN_IN_FIXTURE'));
  const intent: LiveExecutionIntent = {
    idempotencyKey: 'simulation-history-0001', ownerId: 'isolated-owner', credentialOwnerId: 'isolated-owner',
    provider: 'metaapi', symbol: 'ETHUSD', type: 'market', side: 'buy', quantity: 0.01,
    expectedPrice: 2400, stopLoss: 2390, takeProfit: 2420,
  };
  const risk: RiskContext = {
    now: 10_000, marketObservedAt: 9900, referencePrice: 2400, killSwitchObservedAt: 9900, killSwitch: 'clear',
    tradingPermission: 'enabled', userEmergencyStop: false, withdrawalsEnabled: false,
    credentialProvider: 'metaapi', quantityMultiplier: 1, positionSignedQuantity: 0,
    currentExposure: 0, dailyLoss: 0, openPositions: 0, observedSpreadBps: 10, estimatedSlippageBps: 5,
    limits: { maxOrderNotional: 100, maxExposure: 500, maxDailyLoss: 25, maxOpenPositions: 3,
      maxLeverage: 1, maxDataAgeMs: 5000, maxSpreadBps: 25, maxSlippageBps: 20 },
  };
  const environment = {
    LIVE_TRADING_ENABLED: 'true', MIDAS_D2_DECISION: 'LIVE_APPROVED', NIYAMA_LIVE_EXECUTION: 'APPROVED',
    LIVE_TRADING_APPROVAL_REF: 'fixture:simulation-only',
    MIDAS_VANTAGE_RISK_MAX_ORDER_NOTIONAL: '100', MIDAS_VANTAGE_RISK_MAX_EXPOSURE: '500',
    MIDAS_VANTAGE_RISK_MAX_DAILY_LOSS: '25', MIDAS_VANTAGE_RISK_MAX_OPEN_POSITIONS: '3',
    MIDAS_VANTAGE_RISK_MAX_LEVERAGE: '1', MIDAS_VANTAGE_RISK_MAX_DATA_AGE_MS: '5000',
    MIDAS_VANTAGE_RISK_MAX_SPREAD_BPS: '25', MIDAS_VANTAGE_RISK_MAX_SLIPPAGE_BPS: '20',
  };
  const records = new Map<string, LiveExecutionRecord>();
  const states: string[] = [];
  const ledger: LiveExecutionLedger = {
    async prepare(key, value) {
      const previous = records.get(key);
      if (previous) return { inserted: false, record: previous };
      const record: LiveExecutionRecord = { intent: value, state: 'prepared', updatedAt: risk.now };
      records.set(key, record);
      states.push('prepared');
      return { inserted: true, record };
    },
    async mark(key, state, receipt) {
      const previous = records.get(key);
      if (!previous) throw new Error('UNKNOWN_FIXTURE_RECORD');
      const record: LiveExecutionRecord = { ...previous, state, updatedAt: risk.now,
        ...(receipt ? { receipt, providerOrderId: receipt.providerOrderId } : {}) };
      records.set(key, record);
      states.push(state);
      return record;
    },
  };
  let completeCosts = false;
  let submissions = 0;
  const fetchImpl = vi.fn<typeof fetch>(async (input, init) => {
    const url = new URL(String(input));
    expect(url.origin).toBe('https://mt-client-api-v1.london.agiliumtrade.ai');
    expect(url.pathname).toMatch(/^\/users\/current\/accounts\/isolated-account\//);
    expect(init?.redirect).toBe('error');
    if (url.pathname.endsWith('/trade')) {
      expect(init?.method).toBe('POST');
      expect(JSON.parse(String(init?.body))).toMatchObject({
        actionType: 'ORDER_TYPE_BUY', volume: 0.01, stopLoss: 2390, takeProfit: 2420,
      });
      submissions += 1;
      return Response.json({ stringCode: 'TRADE_RETCODE_DONE', orderId: '42' });
    }
    expect(init?.method ?? 'GET').toBe('GET');
    if (url.pathname.endsWith('/orders/42')) return new Response(null, { status: 404 });
    if (url.pathname.endsWith('/history-orders/ticket/42')) return Response.json([{
      id: '42', positionId: 'p42', state: 'ORDER_STATE_FILLED', volume: 0.01, currentVolume: 0,
    }]);
    if (url.pathname.endsWith('/history-deals/position/p42')) {
      const deal = { id: 'deal42', orderId: '42', positionId: 'p42', volume: 0.01, price: 2400,
        swap: 0, ...(completeCosts ? { commission: -0.02 } : {}) };
      return Response.json([deal, deal]);
    }
    throw new Error('UNEXPECTED_FIXTURE_REQUEST');
  });
  const adapter = new MetaApiExecutionAdapter(createMetaApiTradeTransport({
    token: 'synthetic-only', accountId: 'isolated-account', region: 'london', fetchImpl,
  }));
  const input = { intent, risk, ledger, adapter, environment };
  const first = await executeLiveIntent(input);
  expect(first).toMatchObject({ state: 'unknown', reason: 'RECONCILIATION_UNAVAILABLE' });
  expect([...records.values()][0].providerOrderId).toBe('42');
  expect(states).not.toContain('confirmed');
  completeCosts = true;
  const recovered = await executeLiveIntent(input);
  expect(recovered).toMatchObject({ state: 'confirmed', replayed: true,
    receipt: { providerOrderId: '42', filledQuantity: 0.01, averagePrice: 2400, fees: 0.02 } });
  const readsBeforeReplay = fetchImpl.mock.calls.length;
  expect(await executeLiveIntent(input)).toMatchObject({ state: 'confirmed', replayed: true });
  expect(fetchImpl).toHaveBeenCalledTimes(readsBeforeReplay);
  expect(submissions).toBe(1);
  expect(records.size).toBe(1);
  expect(states.filter(state => state === 'prepared')).toHaveLength(1);
  expect(outbound).not.toHaveBeenCalled();
});
