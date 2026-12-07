import assert from 'node:assert/strict';
import { afterEach, beforeEach, mock, test } from 'node:test';

const calls: Array<{ target: 'user' | 'service'; name: string; args: Record<string, unknown> }> = [];
let currentUser = '11111111-1111-4111-8111-111111111111';

const userRpc = async (name: string, args: Record<string, unknown>) => {
  calls.push({ target: 'user', name, args });
  return { data: '22222222-2222-4222-8222-222222222222', error: null };
};
const serviceRpc = async (name: string, args: Record<string, unknown>) => {
  calls.push({ target: 'service', name, args });
  return { data: name === 'revoke_live_trading_authorization' ? true : '33333333-3333-4333-8333-333333333333', error: null };
};

mock.module('next/headers', { namedExports: { cookies: async () => ({ getAll: () => [] }) } });
mock.module('@/lib/supabase/request-client', { namedExports: {
  createReadOnlyServerClient: () => ({ auth: { getUser: async () => ({ data: { user: { id: currentUser } }, error: null }) },
    rpc: userRpc }),
} });
mock.module('@/lib/supabase/server', { namedExports: {
  createServiceClient: () => ({ schema: () => ({ rpc: serviceRpc }) }),
} });

const route = await import('./route.ts');
const confirmation = 'J’autorise MIDAS à exécuter des ordres réels dans mes plafonds.';
const originalEnv = { ...process.env };

beforeEach(() => {
  calls.length = 0;
  currentUser = '11111111-1111-4111-8111-111111111111';
  process.env.MIDAS_PERSONAL_OWNER_ID = currentUser;
  process.env.MIDAS_LIVE_CONSENT_VERSION = 'live-v1';
  process.env.LIVE_TRADING_ENABLED = 'false';
});

afterEach(() => {
  process.env = { ...originalEnv };
});

test('personal consent uses a service-only RPC and remains pending while live is disabled', async () => {
  const response = await route.POST(new Request('https://midas.purama.dev/api/live/authorizations', {
    method: 'POST', headers: { origin: 'https://midas.purama.dev', 'content-type': 'application/json' },
    body: JSON.stringify({ provider: 'kraken', credentialSource: 'system', connectionId: null, consent: true, confirmation }),
  }));
  assert.equal(response.status, 202);
  assert.deepEqual(await response.json(), { id: '33333333-3333-4333-8333-333333333333', status: 'pending',
    credentialSource: 'system', liveTradingEnabled: false });
  assert.deepEqual(calls, [{ target: 'service', name: 'request_system_live_trading_authorization', args: {
    p_user_id: currentUser, p_provider: 'kraken', p_consent_version: 'live-v1',
  } }]);
});

test('a client account cannot request system credentials', async () => {
  process.env.MIDAS_PERSONAL_OWNER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const response = await route.POST(new Request('https://midas.purama.dev/api/live/authorizations', {
    method: 'POST', headers: { origin: 'https://midas.purama.dev', 'content-type': 'application/json' },
    body: JSON.stringify({ provider: 'kraken', credentialSource: 'system', connectionId: null, consent: true, confirmation }),
  }));
  assert.equal(response.status, 403);
  assert.equal(calls.length, 0);
});

test('MetaApi consent is retired before any authorization RPC', async () => {
  const response = await route.POST(new Request('https://midas.purama.dev/api/live/authorizations', {
    method: 'POST', headers: { origin: 'https://midas.purama.dev', 'content-type': 'application/json' },
    body: JSON.stringify({ provider: 'metaapi', credentialSource: 'system', connectionId: null, consent: true, confirmation }),
  }));
  assert.equal(response.status, 410);
  assert.equal((await response.json()).code, 'METAAPI_OPERATIONAL_PATH_RETIRED');
  assert.equal(calls.length, 0);
});

test('an existing MetaApi authorization can still be revoked', async () => {
  const response = await route.DELETE(new Request('https://midas.purama.dev/api/live/authorizations', {
    method: 'DELETE', headers: { origin: 'https://midas.purama.dev', 'content-type': 'application/json' },
    body: JSON.stringify({ provider: 'metaapi' }),
  }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { revoked: true });
  assert.deepEqual(calls, [{ target: 'service', name: 'revoke_live_trading_authorization', args: {
    p_user_id: currentUser, p_provider: 'metaapi',
  } }]);
});

test('client consent stays bound to its own verified connection RPC', async () => {
  const connectionId = '44444444-4444-4444-8444-444444444444';
  const response = await route.POST(new Request('https://midas.purama.dev/api/live/authorizations', {
    method: 'POST', headers: { origin: 'https://midas.purama.dev', 'content-type': 'application/json' },
    body: JSON.stringify({ provider: 'kraken', credentialSource: 'user', connectionId, consent: true, confirmation }),
  }));
  assert.equal(response.status, 202);
  assert.deepEqual(calls, [{ target: 'user', name: 'request_live_trading_authorization', args: {
    p_provider: 'kraken', p_connection_id: connectionId, p_consent_version: 'live-v1',
  } }]);
});
