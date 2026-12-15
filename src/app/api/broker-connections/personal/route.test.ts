import assert from 'node:assert/strict';
import { beforeEach, mock, test } from 'node:test';

let user: { id: string } | null = null;
let probes = 0;
let capitalReads = 0;
const request = () => new Request('https://midas.invalid/api/broker-connections/personal', {
  headers: { 'X-Midas-Verify': 'personal', 'Sec-Fetch-Site': 'same-origin' },
});
mock.module('@/lib/live-execution/capital-personal-read', { namedExports: { probeCapitalPersonalRead: async () => {
  capitalReads++;
  return { status: 'up', checks: ['session', 'account'], permissions: { trading: 'unknown' },
    accountId: 'synthetic-provider-secret', balance: 321, token: 'synthetic-provider-secret' };
} } });
let providerFailure = false;
mock.module('next/headers', { namedExports: { cookies: async () => ({ getAll: () => [] }) } });
mock.module('@/lib/supabase/request-client', { namedExports: { createReadOnlyServerClient: () => ({
  auth: { getUser: async () => ({ data: { user }, error: null }) },
}) } });
mock.module('@/lib/brokers/server-readiness', { namedExports: { getBrokerReadiness: async () => {
  probes++;
  if (providerFailure) throw new Error('synthetic-provider-secret');
  const safe = { status: 'up', checks: ['account'], permissions: { trading: 'unknown' }, secret: 'synthetic-provider-secret' };
  return { providers: { kraken: safe, metaapi: { status: 'disabled', checks: [], reason: 'provider_disabled' }, binance: safe } };
} } });
const { GET } = await import('./route.ts');
beforeEach(() => { user = null; probes = 0; capitalReads = 0; providerFailure = false; process.env.MIDAS_PERSONAL_OWNER_ID = 'owner'; });
test('anonymous and other accounts are rejected before touching personal providers', async () => {
  assert.equal((await GET(request())).status, 401);
  user = { id: 'other-user' }; assert.equal((await GET(request())).status, 403); assert.equal(probes, 0); assert.equal(capitalReads, 0);
});
test('missing owner configuration cannot grant access', async () => {
  delete process.env.MIDAS_PERSONAL_OWNER_ID; user = { id: 'owner' };
  assert.equal((await GET(request())).status, 403); assert.equal(probes, 0); assert.equal(capitalReads, 0);
});
test('owner receives only allowlisted read-only receipts, never credentials or live activation', async () => {
  user = { id: 'owner' }; const response = await GET(request()); const body = await response.json();
  assert.equal(response.status, 200); assert.equal(body.ordersEnabled, false);
  assert.deepEqual(body.providers.map((p: { provider: string }) => p.provider), ['kraken', 'metaapi', 'capital']);
  assert.equal(capitalReads, 1);
  assert.equal(body.providers[1].status, 'disabled');
  assert.deepEqual(body.providers[2], { provider: 'capital', status: 'up', checks: ['session', 'account'],
    reason: null, permissions: { trading: 'unknown' }, observedAt: body.providers[2].observedAt });
  assert.ok(!JSON.stringify(body).includes('synthetic-provider-secret'));
  assert.match(response.headers.get('cache-control')!, /private, no-store/);
});
test('provider exceptions remain redacted and never report connected', async () => {
  user = { id: 'owner' }; providerFailure = true; const response = await GET(request());
  assert.equal(response.status, 503); assert.ok(!(await response.text()).includes('synthetic-provider-secret'));
});

test('navigation, cross-origin and HEAD requests cannot trigger a personal probe', async () => {
  user = { id: 'owner' };
  const cross = request();
  cross.headers.set('Sec-Fetch-Site', 'cross-site');
  for (const req of [new Request(request().url), cross, new Request(request(), { method: 'HEAD' })]) {
    const response = await GET(req);
    assert.equal(response.status, 403);
    assert.match(response.headers.get('cache-control')!, /private, no-store/);
  }
  assert.equal(probes, 0);
  assert.equal(capitalReads, 0);
});
