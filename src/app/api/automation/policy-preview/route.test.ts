import assert from 'node:assert/strict';
import { test, mock } from 'node:test';
let user: { id: string } | null = { id: 'owner' };
let row: { max_open_positions: number; version: number } | null = { max_open_positions: 1, version: 4 };
const filters: unknown[] = [];
mock.module('next/headers', { namedExports: { cookies: async () => ({ getAll: () => [] }) } });
mock.module('@/lib/supabase/request-client', { namedExports: { createReadOnlyServerClient: () => ({
  auth: { getUser: async () => ({ data: { user }, error: null }) }, from: () => {
    const query = { select: () => query, eq: (field: string, value: unknown) => { filters.push([field, value]); return query; },
      maybeSingle: async () => ({ data: row, error: null }) }; return query;
  },
}) } });
mock.module('@/lib/live-execution/risk-settings', { namedExports: {
  providerRiskCeilings: () => ({ configured: true, ceilings: { maxOpenPositions: 3 } }),
} });
const { POST } = await import('./route.ts');
const request = (value: unknown) => new Request('https://midas.invalid/api/automation/policy-preview', {
  method: 'POST', body: JSON.stringify(value), headers: { 'Content-Type': 'application/json' },
});
test('policy preview binds authenticated owner and never persists or activates preferences', async () => {
  const response = await POST(request({ provider: 'kraken', mode: 'dynamic' }));
  assert.equal(response.status, 200); assert.match(response.headers.get('cache-control')!, /private, no-store/);
  const body = await response.json(); assert.equal(body.activated, false); assert.equal(body.persistence, 'none');
  assert.equal(body.settings.maxOpenPositions, 1); assert.equal(body.riskSettingsVersion, 4);
  assert.deepEqual(filters, [['user_id', 'owner'], ['provider', 'kraken']]);
});
test('policy preview refuses caller-supplied identity and missing saved limits', async () => {
  assert.equal((await POST(request({ provider: 'kraken', mode: 'dynamic', user_id: 'other' }))).status, 400);
  row = null; assert.equal((await POST(request({ provider: 'kraken', mode: 'dynamic' }))).status, 503);
});
test('policy preview requires a verified session before reading settings', async () => {
  user = null; filters.length = 0;
  assert.equal((await POST(request({ provider: 'kraken', mode: 'dynamic' }))).status, 401);
  assert.deepEqual(filters, []);
});
