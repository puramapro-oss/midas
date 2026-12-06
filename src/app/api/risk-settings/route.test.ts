import assert from 'node:assert/strict';
import { after, beforeEach, mock, test } from 'node:test';

process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://staging.invalid';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'synthetic-public-key';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'synthetic-service-key';
const previousAuthUrl = process.env.AUTH_URL;
process.env.AUTH_URL = 'http://127.0.0.1:4623';

const riskEnvironment = {
  MIDAS_KRAKEN_RISK_MAX_ORDER_NOTIONAL: '100',
  MIDAS_KRAKEN_RISK_MAX_EXPOSURE: '500',
  MIDAS_KRAKEN_RISK_MAX_DAILY_LOSS: '50',
  MIDAS_KRAKEN_RISK_MAX_OPEN_POSITIONS: '3',
  MIDAS_KRAKEN_RISK_MAX_LEVERAGE: '1',
  MIDAS_KRAKEN_RISK_MAX_DATA_AGE_MS: '5000',
  MIDAS_KRAKEN_RISK_MAX_SPREAD_BPS: '10',
  MIDAS_KRAKEN_RISK_MAX_SLIPPAGE_BPS: '10',
} as const;

const previousEnvironment = new Map<string, string | undefined>();
for (const [name, value] of Object.entries(riskEnvironment)) {
  previousEnvironment.set(name, process.env[name]);
  process.env[name] = value;
}

let currentUser: { id: string } | null = { id: 'owner-A' };
let storedRow: Record<string, unknown> | null = null;
let readError: { code: string } | null = null;
let rpcError: { code: string } | null = null;
let rpcCalls: Array<{ name: string; parameters: Record<string, unknown> }> = [];

mock.module('next/headers', { namedExports: { cookies: async () => ({ getAll: () => [] }) } });
mock.module('@/lib/supabase/request-client', { namedExports: {
  createReadOnlyServerClient: () => ({
    auth: { getUser: async () => ({ data: { user: currentUser }, error: null }) },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: storedRow, error: readError }) }) }) }),
  }),
} });
mock.module('@/lib/supabase/server', { namedExports: {
  createServiceClient: () => ({ schema: () => ({ rpc: async (name: string, parameters: Record<string, unknown>) => {
    rpcCalls.push({ name, parameters });
    return { data: rpcError ? null : storedRow, error: rpcError };
  } }) }),
} });

const { GET, PATCH } = await import('./route.ts');

const storedSettings = {
  max_order_notional: 100, max_exposure: 500, max_daily_loss: 50, max_open_positions: 3,
  max_leverage: 1, max_data_age_ms: 5000, max_spread_bps: 10, max_slippage_bps: 10,
  emergency_stop: true, version: 2, updated_at: '2026-10-15T00:00:00.000Z',
};

const patchBody = {
  provider: 'kraken', expectedVersion: 1, maxOrderNotional: 100, maxExposure: 500,
  maxDailyLoss: 50, maxOpenPositions: 3, maxLeverage: 1, maxDataAgeMs: 5000,
  maxSpreadBps: 10, maxSlippageBps: 10, emergencyStop: true,
};

beforeEach(() => {
  currentUser = { id: 'owner-A' };
  storedRow = storedSettings;
  readError = null;
  rpcError = null;
  rpcCalls = [];
});

after(() => {
  for (const [name, value] of previousEnvironment) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  if (previousAuthUrl === undefined) delete process.env.AUTH_URL;
  else process.env.AUTH_URL = previousAuthUrl;
});

test('risk settings are owner-authenticated and never claim live execution', async () => {
  currentUser = null;
  assert.equal((await GET(new Request('https://midas.invalid/api/risk-settings?provider=kraken'))).status, 401);

  currentUser = { id: 'owner-A' };
  const response = await GET(new Request('https://midas.invalid/api/risk-settings?provider=kraken'));
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.settings.version, 2);
  assert.equal(body.liveTradingEnabled, false);
  assert.equal(response.headers.get('cache-control'), 'no-store, max-age=0');
});

test('risk settings writes bind the authenticated owner and server ceilings', async () => {
  const response = await PATCH(new Request('https://midas.invalid/api/risk-settings', {
    method: 'PATCH', headers: { origin: 'https://midas.invalid', 'content-type': 'application/json' },
    body: JSON.stringify(patchBody),
  }));
  assert.equal(response.status, 200);
  assert.equal(rpcCalls.length, 1);
  assert.equal(rpcCalls[0]?.name, 'save_user_risk_settings');
  assert.equal(rpcCalls[0]?.parameters.p_user_id, 'owner-A');
  assert.equal(rpcCalls[0]?.parameters.p_ceiling_max_order_notional, 100);
  assert.equal((await response.json()).liveTradingEnabled, false);
});

test('risk settings accept the configured browser origin behind the staging proxy', async () => {
  const response = await PATCH(new Request('http://0.0.0.0:3000/api/risk-settings', {
    method: 'PATCH', headers: { origin: 'http://127.0.0.1:4623', 'content-type': 'application/json' },
    body: JSON.stringify(patchBody),
  }));
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.settings.version, 2);
  assert.equal(rpcCalls.length, 1);
});

test('risk settings reject cross-origin and above-ceiling writes before storage', async () => {
  const crossOrigin = await PATCH(new Request('https://midas.invalid/api/risk-settings', {
    method: 'PATCH', headers: { origin: 'https://attacker.invalid', 'content-type': 'application/json' },
    body: JSON.stringify(patchBody),
  }));
  assert.equal(crossOrigin.status, 403);

  const overCeiling = await PATCH(new Request('https://midas.invalid/api/risk-settings', {
    method: 'PATCH', headers: { origin: 'https://midas.invalid', 'content-type': 'application/json' },
    body: JSON.stringify({ ...patchBody, maxOrderNotional: 101 }),
  }));
  assert.equal(overCeiling.status, 422);
  assert.equal(rpcCalls.length, 0);
});

test('risk settings expose version conflicts as non-success', async () => {
  rpcError = { code: '40001' };
  const response = await PATCH(new Request('https://midas.invalid/api/risk-settings', {
    method: 'PATCH', headers: { origin: 'https://midas.invalid', 'content-type': 'application/json' },
    body: JSON.stringify(patchBody),
  }));
  const body = await response.json();
  assert.equal(response.status, 409);
  assert.equal(body.state, 'unknown');
});
