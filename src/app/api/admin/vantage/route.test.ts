import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { BrokerReadError } from '@/lib/data/broker-read';

process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://staging.invalid';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'synthetic-public-key';

let currentUser: { id: string } | null = null;
let currentRole: string | null = null;
const providerFailure = false;
const provisioningDenied = false;
const accountServer = 'VantageMarkets-Live 6';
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

test('an authorized MetaApi read is retired before any provider call', async () => {
  currentUser = { id: 'admin' }; currentRole = 'super_admin'; created = 0;
  const response = await GET();
  const body = await response.json();
  assert.equal(response.status, 410);
  assert.equal(body.code, 'METAAPI_OPERATIONAL_PATH_RETIRED');
  assert.equal(body.liveTradingEnabled, false);
  assert.equal(created, 0);
  process.env.MIDAS_PERSONAL_OWNER_ID = 'personal-owner';
  currentUser = { id: 'personal-owner' }; currentRole = 'user'; created = 0;
  try {
    assert.equal((await GET()).status, 410);
    assert.equal(created, 0);
    currentUser = { id: 'another-user' };
    assert.equal((await GET()).status, 403);
    assert.equal(created, 0);
  } finally { delete process.env.MIDAS_PERSONAL_OWNER_ID; }
});
