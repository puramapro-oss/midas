import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { BrokerReadError } from '@/lib/data/broker-read';

process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://staging.invalid';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'synthetic-public-key';

let currentUser: { id: string } | null = null;
let currentRole: string | null = null;
let providerFailure = false;
let provisioningDenied = false;
let accountServer = 'VantageMarkets-Live 6';
let created = 0;
let disconnected = 0;
const calls: string[] = [];

mock.module('next/headers', { namedExports: { cookies: async () => ({ getAll: () => [] }) } });
mock.module('@/lib/supabase/request-client', { namedExports: {
  createReadOnlyServerClient: () => ({
    auth: { getUser: async () => ({ data: { user: currentUser }, error: null }) },
    from: () => ({ select: () => ({ eq: () => ({ single: async () => ({
      data: currentRole ? { role: currentRole } : null,
      error: null,
    }) }) }) }),
  }),
} });
mock.module('@/lib/brokers/metaapi/server-config', { namedExports: {
  assertVantageMetaApiIdentity: () => undefined,
  assertVantageMetaApiTradingAccount: (account: { tradeAllowed?: boolean; investorMode?: boolean }) => {
    if (account.tradeAllowed !== true || account.investorMode !== false) throw new Error('disabled');
  },
  VANTAGE_METAAPI_IDENTITY: { server: 'VantageMarkets-Live 6' },
  createVantageMetaApiReadonlyConnector: () => {
    created++;
    return {
      connect: async () => { calls.push('connect'); if (providerFailure) throw new Error('provider detail must not leak'); },
      disconnect: async () => { disconnected++; calls.push('disconnect'); },
      getProvisioningStatus: async () => {
        if (provisioningDenied) throw new BrokerReadError({ state: 'failed', phases: ['sent', 'failed'], status: 403,
          body: null, attempts: 1, started_at: 1, completed_at: 2, reason: 'provisioning denied' });
        return { name: 'MIDAS-Vantage-MT4-RO', server: 'VantageMarkets-Live 6',
          platform: 'mt4', state: 'DEPLOYED', connectionStatus: 'CONNECTED' };
      },
      getAccountDetails: async () => ({ balance: 1000, equity: 1010, margin: 10, freeMargin: 1000, currency: 'USD', server: accountServer,
        platform: 'mt4', type: 'ACCOUNT_TRADE_MODE_REAL', tradeAllowed: true, investorMode: false }),
      getPositions: async () => [],
      getHistory: async () => [],
      getMarketSnapshot: async () => ({ symbol: 'EUR/USD', bid: 1.1, ask: 1.2, last: 1.15, timestamp: Date.now() }),
    };
  },
} });

const { GET } = await import('./route.ts');

test('Vantage admin route fails closed before any provider call', async () => {
  currentUser = null; currentRole = null; created = 0;
  assert.equal((await GET()).status, 401);
  currentUser = { id: 'member' }; currentRole = 'user';
  assert.equal((await GET()).status, 403);
  assert.equal(created, 0);
});

test('Vantage admin route refuses to start without isolated Auth configuration', async () => {
  const previous = process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  try {
    assert.equal((await GET()).status, 503);
    assert.equal(created, 0);
  } finally {
    process.env.NEXT_PUBLIC_SUPABASE_URL = previous;
  }
});

test('Vantage admin route exposes confirmed read-only data without credential or account identity', async () => {
  currentUser = { id: 'admin' }; currentRole = 'super_admin'; providerFailure = false;
  calls.length = 0; disconnected = 0;
  const response = await GET();
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual(body.account, { balance: 1000, equity: 1010, margin: 10, freeMargin: 1000, currency: 'USD' });
  assert.equal(body.provisioning.connectionStatus, 'CONNECTED');
  assert.equal(body.liveTradingEnabled, false);
  assert.equal(body.tradingPermission, 'enabled');
  assert.equal(/token|accountId|synthetic/i.test(JSON.stringify(body)), false);
  assert.deepEqual(calls, ['connect', 'disconnect']);
  assert.equal(disconnected, 1);
});

test('Vantage admin route returns an unknown state without leaking provider errors', async () => {
  currentUser = { id: 'admin' }; currentRole = 'super_admin'; providerFailure = true;
  calls.length = 0; disconnected = 0;
  const response = await GET();
  const body = await response.json();
  assert.equal(response.status, 503);
  assert.equal(body.status, 'unavailable');
  assert.equal(body.liveTradingEnabled, false);
  assert.equal(JSON.stringify(body).includes('provider detail'), false);
  assert.equal(disconnected, 1);
});

test('personal owner can confirm provider trading rights even when provisioning scope is denied', async () => {
  process.env.MIDAS_PERSONAL_OWNER_ID = 'personal-owner';
  currentUser = { id: 'personal-owner' }; currentRole = 'user'; providerFailure = false; provisioningDenied = true;
  try {
    const response = await GET(); const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.provisioning, null);
    assert.equal(body.provisioningStatus, 'scope_denied');
    assert.equal(body.accountServer, 'VantageMarkets-Live 6');
    assert.equal(body.liveTradingEnabled, false);
    assert.equal(body.tradingPermission, 'enabled');
    currentUser = { id: 'another-user' }; created = 0;
    assert.equal((await GET()).status, 403);
    assert.equal(created, 0);
  } finally { delete process.env.MIDAS_PERSONAL_OWNER_ID; provisioningDenied = false; }
});

test('provisioning fallback still refuses a mismatching financial account server', async () => {
  currentUser = { id: 'admin' }; currentRole = 'super_admin'; providerFailure = false;
  accountServer = 'another-broker';
  try {
    for (const denied of [false, true]) {
      provisioningDenied = denied;
      assert.equal((await GET()).status, 503);
    }
  }
  finally { provisioningDenied = false; accountServer = 'VantageMarkets-Live 6'; }
});
