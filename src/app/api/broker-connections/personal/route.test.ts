import assert from 'node:assert/strict';
import { beforeEach, mock, test } from 'node:test';

let user: { id: string } | null = null;
let probes = 0;
let providerFailure = false;
mock.module('next/headers', { namedExports: { cookies: async () => ({ getAll: () => [] }) } });
mock.module('@/lib/supabase/request-client', { namedExports: { createReadOnlyServerClient: () => ({
  auth: { getUser: async () => ({ data: { user }, error: null }) },
}) } });
mock.module('@/lib/brokers/server-readiness', { namedExports: { getBrokerReadiness: async () => {
  probes++;
  if (providerFailure) throw new Error('synthetic-provider-secret');
  const safe = { status: 'up', checks: ['account'], permissions: { trading: 'unknown' }, secret: 'synthetic-provider-secret' };
  return { providers: { kraken: safe, metaapi: safe, binance: safe } };
} } });
const { GET } = await import('./route.ts');
beforeEach(() => { user = null; probes = 0; providerFailure = false; process.env.MIDAS_PERSONAL_OWNER_ID = 'owner'; });
test('anonymous and other accounts are rejected before touching personal providers', async () => {
  assert.equal((await GET()).status, 401);
  user = { id: 'other-user' }; assert.equal((await GET()).status, 403); assert.equal(probes, 0);
});
test('missing owner configuration cannot grant access', async () => {
  delete process.env.MIDAS_PERSONAL_OWNER_ID; user = { id: 'owner' };
  assert.equal((await GET()).status, 403); assert.equal(probes, 0);
});
test('owner receives only the two read-only receipts, never credentials or live activation', async () => {
  user = { id: 'owner' }; const response = await GET(); const body = await response.json();
  assert.equal(response.status, 200); assert.equal(body.ordersEnabled, false);
  assert.deepEqual(body.providers.map((p: { provider: string }) => p.provider), ['kraken', 'metaapi']);
  assert.ok(!JSON.stringify(body).includes('synthetic-provider-secret'));
  assert.match(response.headers.get('cache-control')!, /private, no-store/);
});
test('provider exceptions remain redacted and never report connected', async () => {
  user = { id: 'owner' }; providerFailure = true; const response = await GET();
  assert.equal(response.status, 503); assert.ok(!(await response.text()).includes('synthetic-provider-secret'));
});
