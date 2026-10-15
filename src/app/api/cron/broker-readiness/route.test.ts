import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import type { NextRequest } from 'next/server';

let authorized = false;
mock.module('@/lib/cron-auth', { namedExports: {
  assertCronAuth: () => authorized ? null : Response.json({ error: 'Unauthorized' }, { status: 401 }),
} });
mock.module('@/lib/brokers/server-readiness', { namedExports: {
  getBrokerReadiness: async () => ({ success: true, mode: 'read_only', liveTradingEnabled: false,
    providers: { metaapi: { status: 'up' }, binance: { status: 'disabled' }, kraken: { status: 'up' } } }),
} });

const { GET } = await import('./route.ts');

test('broker readiness authorizes before any provider result is returned', async () => {
  const denied = await GET(new Request('http://localhost/api/cron/broker-readiness') as NextRequest);
  assert.equal(denied.status, 401);

  authorized = true;
  const response = await GET(new Request('http://localhost/api/cron/broker-readiness') as NextRequest);
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.equal(body.mode, 'read_only');
  assert.equal(body.liveTradingEnabled, false);
});
