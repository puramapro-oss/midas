import assert from 'node:assert/strict';
import { test, mock } from 'node:test';
import { NextRequest } from 'next/server';
let result: Record<string, unknown> = { enabled: false, mode: 'observation_only', processed: 0, unknown: 0 };
let fail = false;
mock.module('@/lib/live-execution/reconciliation', { namedExports: {
  reconcilePendingLiveIntents: async () => { if (fail) throw new Error('private upstream detail'); return result; },
} });
const { GET } = await import('./route.ts');
const request = (token = 'test-cron-secret-with-enough-entropy') => new NextRequest('https://midas.invalid/api/cron/live-reconciliation', {
  headers: { authorization: `Bearer ${token}` },
});
process.env.CRON_SECRET = 'test-cron-secret-with-enough-entropy';
process.env.LIVE_TRADING_ENABLED = 'false';
test('cron failure remains observation-only and cannot claim trading enabled', async () => {
  fail = true;
  const response = await GET(request()); const body = await response.json();
  assert.equal(response.status, 503); assert.equal(body.enabled, false);
  assert.equal(body.mode, 'observation_only'); assert.equal(body.reason, 'LIVE_TRADING_DISABLED');
  assert.equal(body.error, 'LIVE_RECONCILIATION_UNAVAILABLE');
  assert.doesNotMatch(JSON.stringify(body), /private upstream/);
  assert.match(response.headers.get('cache-control')!, /private, no-store/);
});
test('overlapping reconciliation returns retryable unavailable rather than healthy', async () => {
  fail = false; result = { enabled: false, mode: 'observation_only', busy: true, processed: 0, unknown: 0 };
  assert.equal((await GET(request())).status, 503);
});
test('cron rejects unauthorized polling before reconciliation', async () => {
  assert.equal((await GET(request('wrong'))).status, 401);
});
