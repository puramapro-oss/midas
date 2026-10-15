import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import type { NextRequest } from 'next/server';

let authorized = false;
mock.module('@/lib/cron-auth', { namedExports: {
  assertCronAuth: () => authorized ? null : Response.json({ error: 'Unauthorized' }, { status: 401 }),
} });

const { GET } = await import('./route.ts');

test('balance cron fails closed instead of claiming an unproven sync', async () => {
  const request = new Request('http://localhost/api/cron/sync-balances') as NextRequest;
  assert.equal((await GET(request)).status, 401);

  authorized = true;
  const response = await GET(request);
  const body = await response.json();
  assert.equal(response.status, 503);
  assert.equal(body.success, false);
  assert.equal(body.state, 'unavailable');
  assert.equal('synced' in body, false);
});
