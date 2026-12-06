import test from 'node:test';
import assert from 'node:assert/strict';
import { createChunks, stringToBase64URL } from '@supabase/ssr';
import { ISOLATED_DASHBOARD_TOKEN } from './isolated-session.ts';
import { createRequestClient, isolatedCookieUser, readAccessToken } from './request-client.ts';
import { readdirSync, readFileSync } from 'node:fs';

const url = 'https://midas-qa.invalid';
const key = 'sb-midas-qa-auth-token';
const cookies = (token: string) => createChunks(key, 'base64-' + stringToBase64URL(JSON.stringify({
  access_token: token, refresh_token: 'must-never-reach-server-auth', expires_at: 0,
  user: { id: 'forged-cookie-user', role: 'service_role' },
})), 70);

test('reads the configured project/chunks only; malformed or absent tokens fail closed', async () => {
  assert.equal(await readAccessToken(url, cookies('opaque-untrusted-bearer')), 'opaque-untrusted-bearer');
  for (const input of [[], [{ name: key, value: '{' }], [{ name: key, value: 'base64-invalid' }],
    [{ name: key, value: '{"user":{"id":"admin"}}' }], cookies('bad\r\nheader')]) {
    assert.equal(await readAccessToken(url, input), null);
  }
  assert.equal(await readAccessToken('https://other.invalid', cookies('token')), null);
});

test('the isolated loopback cookie is accepted without a network user lookup', () => {
  const env = { MIDAS_E2E_ISOLATED: '1', NEXT_PUBLIC_SUPABASE_URL: 'https://127.0.0.1:4612' };
  const cookie = (token: string) => [{
    name: 'sb-127-auth-token',
    value: `base64-${Buffer.from(JSON.stringify({ access_token: token, refresh_token: 'isolated-refresh-not-a-credential', expires_at: 4_000_000_000, user: { id: 'forged', role: 'service_role' } })).toString('base64url')}`,
  }];
  assert.equal(isolatedCookieUser('127.0.0.1:4612', cookie(ISOLATED_DASHBOARD_TOKEN), env)?.email, 'isolated-dashboard@example.test');
  assert.equal(isolatedCookieUser('127.0.0.1:4611', cookie(ISOLATED_DASHBOARD_TOKEN), env)?.id, '11111111-1111-4111-8111-111111111111');
  assert.equal(isolatedCookieUser('127.0.0.1:4612', cookie('isolated-dashboard-session-wrong'), env), null);
  assert.equal(isolatedCookieUser('midas.purama.dev', cookie(ISOLATED_DASHBOARD_TOKEN), env), null);
  assert.equal(isolatedCookieUser('127.0.0.1:4612', cookie(ISOLATED_DASHBOARD_TOKEN), { NEXT_PUBLIC_SUPABASE_URL: 'https://auth.purama.dev' }), null);
});

test('concurrent SSR/API readers verify remotely and use RLS bearer, never refresh a near-expiry cookie', async () => {
  const calls: string[] = [];
  const fetcher: typeof fetch = async (input, init) => {
    const path = new URL(String(input)).pathname;
    calls.push(path);
    assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer synthetic-access');
    assert.ok(!JSON.stringify(init?.body ?? '').includes('must-never-reach-server-auth'));
    if (path === '/auth/v1/user') return Response.json({ id: 'verified-user', app_metadata: {}, user_metadata: {}, aud: 'authenticated', created_at: '' });
    assert.equal(path, '/rest/v1/trades');
    return Response.json([]);
  };
  const snapshot = cookies('synthetic-access');
  await Promise.all(Array.from({ length: 12 }, async () => {
    const client = await createRequestClient(url, 'synthetic-anon', snapshot, fetcher);
    const result = await client.auth.getUser();
    assert.equal(result.data.user?.id, 'verified-user');
    assert.deepEqual((await client.from('trades').select('id')).data, []);
  }));
  assert.equal(calls.length, 24);
  assert.ok(calls.every(path => path !== '/auth/v1/token'));
  assert.deepEqual(snapshot, cookies('synthetic-access'));
});

test('expired/revoked bearer is rejected, not refreshed, hidden, or promoted from cookie user', async () => {
  let calls = 0;
  const client = await createRequestClient(url, 'synthetic-anon', cookies('expired'), async input => {
    calls++;
    assert.equal(new URL(String(input)).pathname, '/auth/v1/user');
    return Response.json({ code: 'bad_jwt', message: 'JWT expired' }, { status: 401 });
  });
  const result = await client.auth.getUser();
  assert.equal(result.data.user, null);
  assert.equal(result.error?.status, 401);
  assert.equal(calls, 1);
  const anonymous = await createRequestClient(url, 'synthetic-anon', [], async () => { throw Error('No token must make no auth request'); });
  assert.equal((await anonymous.auth.getUser()).data.user, null);
});

test('all request consumers use the refresh-free boundary; only PKCE establishes server cookies', () => {
  const direct: string[] = [];
  function walk(directory: URL) {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const url = new URL(entry.name + (entry.isDirectory() ? '/' : ''), directory);
      if (entry.isDirectory()) walk(url);
      else if (/\.tsx?$/.test(entry.name) && !entry.name.includes('.test.') && /import\s+\{[^}]*createServerClient[^}]*\}\s+from\s+['"]@supabase\/ssr['"]/.test(readFileSync(url, 'utf8'))) direct.push(url.pathname.split('/src/')[1]);
    }
  }
  walk(new URL('../../', import.meta.url));
  assert.deepEqual(direct, ['app/api/auth/callback/route.ts']);
});

test('read-only clients preserve each route schema and signed bearer without refresh', async () => {
  const client = createRequestClient(url, 'synthetic-anon', cookies('synthetic-access'), async (_input, options) => {
    const headers = new Headers(options?.headers);
    assert.equal(headers.get('accept-profile'), 'midas');
    assert.equal(headers.get('authorization'), 'Bearer synthetic-access');
    return Response.json([]);
  }, 'midas');
  assert.deepEqual((await client.from('trades').select('id')).data, []);
});

test('isolated staging keeps the public cookie identity while using the private server endpoint', async t => {
  const previous = process.env.SUPABASE_URL;
  process.env.SUPABASE_URL = 'http://supabase-staging.internal:8000';
  t.after(() => {
    if (previous === undefined) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = previous;
  });

  const origins: string[] = [];
  const client = createRequestClient(url, 'synthetic-anon', cookies('synthetic-access'), async (input, options) => {
    origins.push(new URL(String(input)).origin);
    assert.equal(new Headers(options?.headers).get('authorization'), 'Bearer synthetic-access');
    return Response.json({ id: 'verified-user', app_metadata: {}, user_metadata: {}, aud: 'authenticated', created_at: '' });
  });

  assert.equal((await client.auth.getUser()).data.user?.id, 'verified-user');
  assert.deepEqual(origins, ['http://supabase-staging.internal:8000']);
});
