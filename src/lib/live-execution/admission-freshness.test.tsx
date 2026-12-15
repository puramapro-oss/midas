import { afterEach, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ root: vi.fn(), exchange: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({ createServiceClient: mocks.root }));
vi.mock('@/lib/exchange/ccxt-client', () => ({ createExchangeClient: mocks.exchange }));
import { provenCashOwnFunds } from './reference-capital-gate';
import { loadServerLiveAdmission } from './server-admission';
import { assertLiveRisk } from './risk';

afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });
it('uses the actual observation window, including provider latency, for emergency-stop freshness', async () => {
  vi.useFakeTimers(); vi.setSystemTime(100_000);
  for (const [key, value] of Object.entries({ MIDAS_PERSONAL_OWNER_ID: 'owner', KRAKEN_API_KEY: 'synthetic', KRAKEN_API_SECRET: 'synthetic' }))
    vi.stubEnv(key, value);
  const risk = { version: 1, emergency_stop: false, max_order_notional: 100, max_exposure: 200, max_daily_loss: 20,
    max_open_positions: 3, max_leverage: 1, max_data_age_ms: 5000, max_spread_bps: 20, max_slippage_bps: 20 };
  const mandate = { credential_source: 'system', status: 'approved', consent_version: 'fixture', broker_connection_id: null,
    updated_at: new Date(0).toISOString(), approval_ref: 'fixture:approval' };
  const data: Record<string, unknown> = { live_trading_authorizations: mandate, user_risk_settings: risk,
    system_settings: { trading_halted: false, updated_at: new Date(0).toISOString() }, subscriptions: [],
    legal_acceptances: ['cgu', 'cgv', 'confidentialite'].map(doc_type => ({ doc_type })), live_positions: [], live_daily_risk: null };
  const client = { schema: () => client, rpc: async () => ({ data: '0', error: null }), from: (table: string) => {
    const result = { data: data[table], error: null };
    const q = { select: () => q, eq: () => q, in: () => q, limit: () => q, maybeSingle: async () => result,
      single: async () => result, then: (resolve: (r: unknown) => void) => resolve(result) }; return q;
  } };
  mocks.root.mockReturnValue(client);
  let delay = 2000;
  const permissions = ['modify-trades', 'close-trades'];
  mocks.exchange.mockReturnValue({ privatePostGetApiKeyInfo: async () => ({ error: [],
    result: { permissions, ip_allowlist: ['192.0.2.1/32'] } }),
  fetchTicker: async () => { vi.setSystemTime(100_000 + delay); return { bid: 100, ask: 100.01, timestamp: 100_000 }; },
  fetchOrderBook: async () => ({ asks: [[100, 1]], bids: [[100, 1]] }), close: async () => undefined });
  const request = { provider: 'kraken' as const, symbol: 'BTC/USD', side: 'buy' as const, quantity: 0.1, expectedPrice: 100 };
  const admission = await loadServerLiveAdmission('owner', request);
  expect(admission.risk.killSwitchObservedAt).toBe(100_000); expect(admission.risk.now).toBe(102_000);
  const intent = { ...request, idempotencyKey: 'fixture-key', ownerId: 'owner', credentialOwnerId: 'owner',
    type: 'market' as const, stopLoss: 95, takeProfit: 105 };
  expect(() => assertLiveRisk(intent, { ...admission.risk,
    ownFunds: provenCashOwnFunds(admission.risk.now, '10000000', '0'), ownFundsFault: undefined, siblingBooks: [] })).not.toThrow();
  await admission.close?.();
  vi.setSystemTime(100_000); delay = 7000;
  const slow = await loadServerLiveAdmission('owner', request);
  expect(() => assertLiveRisk(intent, slow.risk)).toThrow('KILL_SWITCH_STALE');
  await slow.close?.();
  vi.setSystemTime(100_000); delay = 2000;
  permissions.push('earn-funds');
  const unsafe = await loadServerLiveAdmission('owner', request);
  expect(unsafe.risk.withdrawalsEnabled).toBe(true);
  expect(() => assertLiveRisk(intent, unsafe.risk)).toThrow('WITHDRAWAL_PERMISSION_FORBIDDEN');
  await unsafe.close?.();

  permissions.pop();
  const closeRequest = { ...request, operation: 'close' as const };
  const reducing = await loadServerLiveAdmission('owner', closeRequest);
  await expect(reducing.beforeDispatch?.()).resolves.toBe(false);
  data.system_settings = { trading_halted: true };
  await expect(reducing.beforeDispatch?.()).resolves.toBe(true);
  data.live_trading_authorizations = { ...mandate, status: 'revoked' };
  await expect(reducing.beforeDispatch?.()).rejects.toThrow('LIVE_ADMISSION_CHANGED');
  data.live_trading_authorizations = mandate;
  data.user_risk_settings = { ...risk, version: 2 };
  await expect(reducing.beforeDispatch?.()).rejects.toThrow('LIVE_ADMISSION_CHANGED');
  await reducing.close?.();

  const ticker = vi.fn().mockRejectedValue(new Error('market data unavailable'));
  mocks.exchange.mockReturnValue({ privatePostGetApiKeyInfo: async () => ({ error: [],
    result: { permissions, ip_allowlist: ['192.0.2.1/32'] } }), fetchTicker: ticker });
  const cancellation = await loadServerLiveAdmission('owner', request, 'cancel');
  expect(cancellation.risk.killSwitch).toBe('armed');
  expect(ticker).not.toHaveBeenCalled();
});
