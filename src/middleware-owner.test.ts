import assert from 'node:assert/strict';
import { beforeEach, mock, test } from 'node:test';
import { NextRequest, NextResponse } from 'next/server';

let email: string | null = null;
mock.module('@/lib/supabase/middleware', { namedExports: {
  updateSession: async () => ({
    supabaseResponse: NextResponse.next(),
    user: email ? { id: 'authenticated-user', email } : null,
  }),
} });
const { middleware } = await import('./middleware.ts');
beforeEach(() => { email = null; });
const request = (path: string) => new NextRequest(`https://midas.purama.dev${path}`);

test('confirmed owner can reach administration and personal broker settings', async () => {
  email = 'purama.pro@gmail.com';
  assert.equal((await middleware(request('/admin'))).status, 200);
  assert.equal((await middleware(request('/dashboard/settings/exchanges'))).status, 200);
});

test('unrelated and former owner emails cannot enter administration', async () => {
  for (email of ['other@example.invalid', 'matiss.frasne@gmail.com']) {
    const response = await middleware(request('/admin'));
    assert.equal(response.status, 307);
    assert.equal(new URL(response.headers.get('location')!).pathname, '/dashboard');
  }
});

test('anonymous personal access still requires sign-in', async () => {
  const response = await middleware(request('/dashboard/settings/exchanges'));
  assert.equal(response.status, 307);
  assert.equal(new URL(response.headers.get('location')!).pathname, '/login');
});

test('owner role does not bypass financial route safeguards', async () => {
  email = 'purama.pro@gmail.com';
  assert.equal((await middleware(request('/api/trade/execute'))).status, 403);
  const response = await middleware(request('/dashboard/trading'));
  assert.equal(response.status, 307);
  assert.equal(new URL(response.headers.get('location')!).pathname, '/dashboard/help');
});
