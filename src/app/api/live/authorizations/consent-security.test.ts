import assert from 'node:assert/strict';
import { beforeEach, afterEach, mock, test } from 'node:test';

let user: { id: string } | null;
let rpcCalls = 0;
mock.module('next/headers', { namedExports: { cookies: async () => ({ getAll: () => [] }) } });
mock.module('@/lib/supabase/request-client', { namedExports: {
  createReadOnlyServerClient: () => ({ auth: { getUser: async () => ({ data: { user }, error: null }) },
    rpc: async () => { rpcCalls++; return { data: 'request-id', error: null }; } }),
} });
mock.module('@/lib/supabase/server', { namedExports: { createServiceClient: () => ({ schema: () => ({
  rpc: async () => { rpcCalls++; return { data: 'request-id', error: null }; },
}) }) } });
const { POST } = await import('./route.ts');
const originalEnv = { ...process.env };
const payload = { provider: 'metaapi', credentialSource: 'system', connectionId: null, consent: true,
  confirmation: 'J’autorise MIDAS à exécuter des ordres réels dans mes plafonds.' };
beforeEach(() => {
  user = { id: 'confirmed-owner' }; rpcCalls = 0;
  process.env.MIDAS_PERSONAL_OWNER_ID = user.id;
  process.env.MIDAS_LIVE_CONSENT_VERSION = 'live-v1';
  process.env.LIVE_TRADING_ENABLED = 'false';
});
afterEach(() => { process.env = { ...originalEnv }; });
const submit = (body: unknown = payload, origin = 'https://midas.purama.dev') => POST(new Request('https://midas.purama.dev/api/live/authorizations', {
  method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify(body),
}));
test('anonymous requests cannot record any consent', async () => {
  user = null; assert.equal((await submit()).status, 401); assert.equal(rpcCalls, 0);
});
test('checkbox false, missing confirmation and injected secrets are rejected server-side', async () => {
  for (const body of [{ ...payload, consent: false }, { ...payload, confirmation: '' }, { ...payload, apiKey: 'synthetic' }]) {
    assert.equal((await submit(body)).status, 400);
  }
  assert.equal(rpcCalls, 0);
});
test('a different account cannot use system credentials even with explicit consent', async () => {
  user = { id: 'other-user' }; assert.equal((await submit()).status, 403); assert.equal(rpcCalls, 0);
});
test('foreign origins and missing server consent version fail closed', async () => {
  assert.equal((await submit(payload, 'https://unrelated.invalid')).status, 403);
  delete process.env.MIDAS_LIVE_CONSENT_VERSION;
  assert.equal((await submit()).status, 503); assert.equal(rpcCalls, 0);
});
test('MetaApi personal consent can only become pending while live execution remains disabled', async () => {
  const response = await submit(); assert.equal(response.status, 202);
  assert.deepEqual(await response.json(), { id: 'request-id', status: 'pending', credentialSource: 'system', liveTradingEnabled: false });
  assert.equal(rpcCalls, 1);
});
