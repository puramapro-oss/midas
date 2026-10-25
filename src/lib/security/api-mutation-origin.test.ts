import assert from 'node:assert/strict';
import { beforeEach, mock, test } from 'node:test';
import { NextRequest, NextResponse } from 'next/server';
let sessionCalls = 0;
mock.module('@/lib/supabase/middleware', { namedExports: { updateSession: async () => {
  sessionCalls++; return { supabaseResponse: NextResponse.next(), user: { id: 'synthetic-user' } };
} } });
const { middleware } = await import('../../middleware.ts');
beforeEach(() => {
  sessionCalls = 0;
  for (const name of ['AUTH_URL', 'NEXTAUTH_URL', 'SITE_URL', 'NEXT_PUBLIC_SITE_URL', 'NEXT_PUBLIC_APP_URL']) delete process.env[name];
});
for (const origin of ['https://attacker.invalid', 'https://other.purama.dev', 'null', 'https://midas.test@attacker.invalid', 'https://midas.test/path']) {
  test(`mutation refuses untrusted Origin ${origin} before session work`, async () => {
    const r = await middleware(new NextRequest('https://midas.test/api/account/delete', { method: 'POST',
      headers: { origin, cookie: 'synthetic=session', 'content-type': 'text/plain' }, body: '{"confirm":"DELETE_MY_ACCOUNT"}' }));
    assert.equal(r.status, 403); assert.equal(sessionCalls, 0);
  });
}
test('cookie mutation without origin and originless cross-site browser mutation are refused', async () => {
  for (const headers of [{ cookie: 'synthetic=session' }, { 'sec-fetch-site': 'cross-site' }] as Record<string, string>[]) {
    const r = await middleware(new NextRequest('https://midas.test/api/legal/accept', { method: 'POST', headers }));
    assert.equal(r.status, 403); assert.equal(sessionCalls, 0);
  }
});
test('same-origin and configured public origin behind Docker remain usable', async () => {
  for (const url of ['https://midas.test/api/legal/accept', 'http://0.0.0.0:3000/api/legal/accept']) {
    process.env.SITE_URL = 'https://midas.test';
    const r = await middleware(new NextRequest(url, { method: 'POST', headers: { origin: 'https://midas.test', cookie: 'synthetic=session' } }));
    assert.equal(r.status, 200);
  }
});
test('configured origin does not trust a forged request host or invalid configuration', async () => {
  for (const configured of ['https://midas.test', 'not-a-url']) {
    process.env.SITE_URL = configured;
    const r = await middleware(new NextRequest('https://attacker.invalid/api/legal/accept', { method: 'POST', headers: { origin: 'https://attacker.invalid', cookie: 'synthetic=session' } }));
    assert.equal(r.status, 403);
  }
});
test('signed server transports without browser cookies and OAuth GET are not obstructed', async () => {
  for (const [path, method] of [['/api/stripe/webhook', 'POST'], ['/api/internal/stripe-fulfillment', 'POST'], ['/api/auth/callback', 'GET']] as const) {
    const r = await middleware(new NextRequest(`https://midas.test${path}`, { method }));
    assert.equal(r.status, 200);
  }
});
test('valid origin never bypasses NIYAMA-disabled checkout', async () => {
  const r = await middleware(new NextRequest('https://midas.test/api/stripe/checkout', { method: 'POST', headers: { origin: 'https://midas.test' } }));
  assert.equal(r.status, 403);
});
