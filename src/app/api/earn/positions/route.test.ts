import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import type { NextRequest } from 'next/server';

let authenticated = true;
let dataWrites = 0;

mock.module('next/headers', { namedExports: {
  cookies: async () => ({ getAll: () => [], set: () => undefined }),
} });
mock.module('@/lib/supabase/request-client', { namedExports: {
  createReadOnlyServerClient: () => ({
    auth: { getUser: async () => ({ data: { user: authenticated ? { id: 'synthetic-user' } : null } }) },
    from: () => { dataWrites++; throw new Error('unexpected write'); },
  }),
} });

const { POST } = await import('./route.ts');

test('Binance Earn mutations stay unavailable and never write a synthetic provider success', async () => {
  const request = new Request('http://localhost/api/earn/positions', {
    method: 'POST',
    body: JSON.stringify({ action: 'subscribe', asset: 'BTC', amount: 1 }),
  }) as NextRequest;
  const response = await POST(request);
  const body = await response.json();
  assert.equal(response.status, 410);
  assert.equal(body.state, 'unavailable');
  assert.equal(dataWrites, 0);

  authenticated = false;
  assert.equal((await POST(request)).status, 401);
  assert.equal(dataWrites, 0);
});
