import 'next/dist/server/node-environment-baseline.js';
import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { NextRequest, NextResponse } from 'next/server.js';
import { readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { unstable_doesMiddlewareMatch } from 'next/experimental/testing/server.js';

let user: { id: string; email: string } | null = null;
mock.module('@/lib/supabase/middleware', { namedExports: { updateSession: async () => {
  const supabaseResponse = NextResponse.next();
  supabaseResponse.cookies.set('synthetic-expired-session', '', { maxAge: 0 });
  return { user, supabaseResponse };
} } });
mock.module('next/headers', { namedExports: { cookies: async () => ({ getAll: () => [] }) } });
mock.module('@/lib/supabase/request-client', { namedExports: { createReadOnlyServerClient: () => ({ auth: { getUser: async () => ({ data: { user }, error: null }) } }) } });
mock.module('@supabase/supabase-js', { namedExports: { createClient: () => { throw new Error('Privileged DB must not be reached'); } } });
const { middleware, config } = await import('../../middleware.ts');
const { assertCronAuth } = await import('../cron-auth.ts');
const adminStats = await import('../../app/api/admin/stats/route.ts');
const adminUsers = await import('../../app/api/admin/users/route.ts');
const adminMonitoring = await import('../../app/api/admin/monitoring/route.ts');

test('unauthorized callers cannot enter admin API handlers or construct a service client', async () => {
  for (const identity of [null, { id: 'synthetic-a', email: 'a@example.invalid' }, { id: 'synthetic-b', email: 'b@example.invalid' }]) {
    user = identity;
    for (const handler of [adminStats.GET, adminUsers.GET, adminMonitoring.GET]) {
      const response = await handler(new NextRequest('https://midas.test/api/admin/users') as never);
      assert.equal(response.status, identity ? 403 : 401);
      assert.doesNotMatch(await response.text(), /Privileged DB/);
    }
  }
});
test('cron authorization rejects absent/mismatched secrets before work', () => {
  // Only synthetic values, no inherited key read.
  delete process.env.CRON_SECRET;
  assert.equal(assertCronAuth(new NextRequest('https://midas.test/api/cron/test'))?.status, 503);
  process.env.CRON_SECRET = 'synthetic-cron-only';
  for (const authorization of ['', 'Bearer undefined', 'Bearer synthetic-other']) {
    assert.equal(assertCronAuth(new NextRequest('https://midas.test/api/cron/test', { headers: { authorization } }))?.status, 401);
  }
  assert.equal(assertCronAuth(new NextRequest('https://midas.test/api/cron/test', { headers: { authorization: 'Bearer synthetic-cron-only' } })), null);
});
test('expired-session deletion cookies survive protected-page and non-admin redirects', async () => {
  for (const [identity, path, target] of [[null, '/dashboard', '/login'], [{ id: 'synthetic-a', email: 'a@example.invalid' }, '/admin', '/dashboard']] as const) {
    user = identity;
    const response = await middleware(new NextRequest(`https://midas.test${path}`));
    assert.equal(new URL(response.headers.get('location')!).pathname, target);
    assert.match(response.headers.get('set-cookie') ?? '', /synthetic-expired-session=;.*Max-Age=0/);
  }
});
test('every existing NIYAMA-disabled API remains HTTP 403 for anonymous and authenticated direct requests', async () => {
  const middlewareSource = await readFile(new URL('../../middleware.ts', import.meta.url), 'utf8');
  const prefixes = [...middlewareSource.split('const EDUCATION_ONLY_API_PREFIXES = [')[1].split('];')[0].matchAll(/'([^']+)'/g)].map((match) => match[1]);
  const root = resolve(import.meta.dirname, '../../app/api');
  const routes = (await readdir(root, { recursive: true })).filter((name) => name.endsWith('route.ts'));
  const disabled = routes.map((path) => '/api/' + path.replace(/\/?route.ts$/, '').replace(/\[[^\]]+\]/g, 'synthetic-id')).filter((path) => prefixes.some((prefix) => path.startsWith(prefix)));
  assert.ok(disabled.length >= 63);
  for (const identity of [null, { id: 'synthetic-a', email: 'a@example.invalid' }]) {
    user = identity;
    for (const path of disabled) {
      assert.equal(unstable_doesMiddlewareMatch({ config, url: path }), true, path);
      assert.equal((await middleware(new NextRequest(`https://midas.test${path}`))).status, 403, path);
    }
  }
});
test('asset-like dynamic parameters cannot bypass NIYAMA or protected route middleware', async () => {
  for (const path of ['/api/tax/2025.json', '/api/partner/qr/synthetic.svg', '/go/synthetic.png', '/p/synthetic.js', '/scan/synthetic.json', '/dashboard/synthetic.json', '/admin/synthetic.js', '/compte/synthetic.svg']) {
    assert.equal(unstable_doesMiddlewareMatch({ config, url: path }), true, path);
  }
  for (const path of ['/_next/static/synthetic.js', '/favicon.ico', '/sw.js']) {
    assert.equal(unstable_doesMiddlewareMatch({ config, url: path }), false, path);
  }
  user = null;
  assert.equal((await middleware(new NextRequest('https://midas.test/api/tax/2025.json'))).status, 403);
});
