import assert from 'node:assert/strict';
import { mock, test, beforeEach } from 'node:test';

const SENTINEL = 'SYNTHETIC_STORAGE_SECRET_DO_NOT_RETURN';
let user: { id: string; email: string; created_at: string } | null;
let authError: Error | null;
let authThrows = false;
let storageFailure: 'resolved' | 'rejected' | null;
let calls: { table: string; filters: [string, unknown][]; payload?: Record<string, unknown> }[];
let serviceCalls = 0;
let exchangeError: Error | null;
let exchangeSupabaseUrl: unknown;
let exchangeCookieName: unknown;
const publicUrlVariables = ['AUTH_URL', 'NEXTAUTH_URL', 'SITE_URL', 'NEXT_PUBLIC_SITE_URL', 'NEXT_PUBLIC_APP_URL'] as const;
function from(table: string) {
  const call = { table, filters: [] as [string, unknown][], payload: undefined as Record<string, unknown> | undefined };
  calls.push(call);
  const result = () => {
    if (storageFailure === 'rejected') return Promise.reject(new Error(SENTINEL));
    if (storageFailure === 'resolved') return Promise.resolve({ data: null, error: { message: SENTINEL } });
    const id = call.filters.find(([key]) => ['id', 'user_id', 'account_id'].includes(key))?.[1];
    return Promise.resolve({ data: table === 'profiles' ? { id } : [], error: null });
  };
  const query = {
    select() { return query; },
    eq(key: string, value: unknown) { call.filters.push([key, value]); return query; },
    maybeSingle: result,
    upsert(payload: Record<string, unknown>) { call.payload = payload; return result(); },
    update(payload: Record<string, unknown>) { call.payload = payload; return query; },
    then(onFulfilled: (value: unknown) => unknown, onRejected: (error: unknown) => unknown) {
      return result().then(onFulfilled, onRejected);
    },
  };
  return query;
}
mock.module('@/lib/supabase/server', { namedExports: {
  createClient: async () => ({ auth: { getUser: async () => {
    if (authThrows) throw new Error(SENTINEL);
    return { data: { user }, error: authError };
  } }, from }),
} });
mock.module('@/lib/legal/db', { namedExports: {
  getLegalServiceClient: () => { serviceCalls++; return { from, rpc: async (name: string, params: Record<string, unknown>) => {
    assert.equal(name, 'schedule_account_deletion');
    calls.push({ table: 'account_deletion_requests', filters: [], payload: { user_id: params.p_user_id, reason: params.p_reason } });
    if (storageFailure === 'rejected') throw new Error(SENTINEL);
    return { data: new Date(Date.now() + 30 * 86400000).toISOString(), error: storageFailure === 'resolved' ? { message: SENTINEL } : null };
  } }; },
} });
mock.module('@supabase/ssr', { namedExports: {
  createServerClient: (url: unknown, _key: unknown, options: { cookieOptions?: { name?: string }; cookies: { setAll: (values: unknown[]) => void } }) => {
    exchangeSupabaseUrl = url;
    exchangeCookieName = options.cookieOptions?.name;
    return {
      auth: { exchangeCodeForSession: async () => {
        options.cookies.setAll([{ name: 'synthetic-session', value: 'synthetic-only', options: { httpOnly: true } }]);
        return { error: exchangeError };
      } },
    };
  },
} });
const callback = await import('../../app/api/auth/callback/route.ts');
const exportRoute = await import('../../app/api/legal/my-data/route.ts');
const acceptance = await import('../../app/api/legal/accept/route.ts');
const consent = await import('../../app/api/legal/cookie-consent/route.ts');
const deletion = await import('../../app/api/account/delete/route.ts');

beforeEach(() => {
  user = { id: 'synthetic-a', email: 'a@example.invalid', created_at: '2026-01-01' };
  authError = null; authThrows = false; storageFailure = null; calls = []; serviceCalls = 0; exchangeError = null; exchangeSupabaseUrl = null; exchangeCookieName = null;
  delete process.env.SUPABASE_URL;
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://midas-qa.invalid';
  for (const name of publicUrlVariables) delete process.env[name];
});
function request(body?: unknown) {
  return new Request('https://midas.test/api/?user_id=synthetic-b', {
    method: body === undefined ? 'GET' : 'POST',
    ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } }),
  }) as never;
}

test('OAuth destinations stay same-origin and preserve session cookies on success', async () => {
  for (const next of ['@attacker.invalid', '//attacker.invalid', '/\\attacker.invalid', 'https://attacker.invalid', '/\n/attacker.invalid']) {
    const response = await callback.GET({ url: `https://midas.test/api/auth/callback?code=synthetic&next=${encodeURIComponent(next)}`, cookies: { getAll: () => [] } } as never);
    assert.equal(response.headers.get('location'), 'https://midas.test/dashboard', next);
    assert.match(response.headers.get('set-cookie') ?? '', /synthetic-session=/);
  }
  const response = await callback.GET({ url: 'https://midas.test/api/auth/callback?code=synthetic&next=%2Fdashboard%2Fsettings%3Ftab%3Dsecurity', cookies: { getAll: () => [] } } as never);
  assert.equal(response.headers.get('location'), 'https://midas.test/dashboard/settings?tab=security');
});
test('OAuth failure returns only a generic local error', async () => {
  exchangeError = new Error(SENTINEL);
  const response = await callback.GET({ url: 'https://midas.test/api/auth/callback?code=synthetic', cookies: { getAll: () => [] } } as never);
  assert.equal(response.headers.get('location'), 'https://midas.test/login?error=auth_failed');
  assert.equal(response.headers.get('set-cookie'), null);
});

test('OAuth callback uses the configured public origin instead of the container listener', async () => {
  process.env.AUTH_URL = 'http://127.0.0.1:4623';
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://127.0.0.1:4621';
  process.env.SUPABASE_URL = 'http://kong:8000';
  const success = await callback.GET({
    url: 'http://0.0.0.0:3000/api/auth/callback?code=synthetic&next=%2Fdashboard%2Fsettings',
    cookies: { getAll: () => [] },
  } as never);
  assert.equal(success.headers.get('location'), 'http://127.0.0.1:4623/dashboard/settings');
  assert.equal(exchangeSupabaseUrl, 'http://kong:8000');
  assert.equal(exchangeCookieName, 'sb-127-auth-token');

  exchangeError = new Error(SENTINEL);
  const failure = await callback.GET({
    url: 'http://0.0.0.0:3000/api/auth/callback?code=synthetic',
    cookies: { getAll: () => [] },
  } as never);
  assert.equal(failure.headers.get('location'), 'http://127.0.0.1:4623/login?error=auth_failed');
});

test('OAuth callback fails closed when only an internal listener origin is available', async () => {
  const response = await callback.GET({
    url: 'http://0.0.0.0:3000/api/auth/callback?code=synthetic',
    cookies: { getAll: () => [] },
  } as never);
  assert.equal(response.status, 503);
  assert.equal(response.headers.get('location'), null);
});

test('two independent export identities ignore a forged user_id and scope all 18 reads', async () => {
  for (const id of ['synthetic-a', 'synthetic-b']) {
    user = { id, email: `${id}@example.invalid`, created_at: '2026-01-01' }; calls = [];
    const response = await exportRoute.GET(request());
    assert.equal(response.status, 200);
    assert.match(response.headers.get('cache-control') ?? '', /private.*no-store/);
    assert.equal((await response.json()).compte.id, id);
    assert.equal(calls.length, 18);
    for (const call of calls) assert.deepEqual(call.filters, [[call.table === 'profiles' ? 'id' : call.table === 'identity_fingerprints' ? 'account_id' : 'user_id', id]], call.table);
  }
});
for (const mode of ['resolved', 'rejected'] as const) {
  test(`storage ${mode} errors never yield a successful empty export or raw error`, async () => {
    storageFailure = mode;
    const response = await exportRoute.GET(request());
    assert.equal(response.status, 503);
    assert.match(response.headers.get('cache-control') ?? '', /no-store/);
    assert.doesNotMatch(await response.text(), new RegExp(SENTINEL));
  });
  test(`legal writes hide ${mode} storage errors`, async () => {
    storageFailure = mode;
    for (const [handler, body] of [[acceptance.POST, { docType: 'cgu' }], [consent.POST, { mesure: false, marketing: false }]] as const) {
      const response = await handler(request(body));
      assert.equal(response.status, 500);
      assert.doesNotMatch(await response.text(), /SYNTHETIC_STORAGE_SECRET|debug/);
    }
  });
}
test('anonymous, expired and revoked sessions cannot read or mutate another account', async () => {
  for (const state of ['anonymous', 'expired', 'revoked']) {
    user = null; authError = state === 'anonymous' ? null : new Error(state); calls = []; serviceCalls = 0;
    assert.equal((await exportRoute.GET(request())).status, 401);
    assert.equal((await acceptance.POST(request({ docType: 'cgu' }))).status, 401);
    assert.equal((await deletion.POST(request({ confirm: 'DELETE_MY_ACCOUNT' }))).status, 401);
    assert.equal((await deletion.DELETE(request())).status, 401);
    assert.deepEqual(await (await consent.POST(request({ mesure: true, marketing: true }))).json(), { ok: true, synced: false });
    assert.equal(calls.length, 0); assert.equal(serviceCalls, 0);
  }
});
test('authenticated legal/account writes derive identity and permissions on the server', async () => {
  for (const id of ['synthetic-a', 'synthetic-b']) {
    user = { id, email: `${id}@example.invalid`, created_at: '2026-01-01' }; calls = [];
    assert.equal((await acceptance.POST(request({ docType: 'cgu', user_id: 'forged', version: 'forged' }))).status, 200);
    assert.equal(calls.at(-1)?.payload?.user_id, id);
    assert.notEqual(calls.at(-1)?.payload?.version, 'forged');
    assert.equal((await consent.POST(request({ mesure: false, marketing: false, necessaire: false, user_id: 'forged' }))).status, 200);
    assert.equal(calls.at(-1)?.payload?.user_id, id); assert.equal(calls.at(-1)?.payload?.necessaire, true);
    assert.equal((await deletion.POST(request({ confirm: 'DELETE_MY_ACCOUNT', user_id: 'forged', grace_period_days: 0 }))).status, 200);
    assert.equal(calls.at(-1)?.payload?.user_id, id);
    assert.equal((await deletion.DELETE(request())).status, 200);
    assert.deepEqual(calls.at(-1)?.filters, [['user_id', id], ['status', 'scheduled']]);
  }
});
test('invalid confirmation does not write and permission-denied storage errors stay generic', async () => {
  assert.equal((await deletion.POST(request({ confirm: 'yes' }))).status, 400);
  assert.equal(calls.length, 0);
  storageFailure = 'resolved';
  for (const response of [await deletion.POST(request({ confirm: 'DELETE_MY_ACCOUNT' })), await deletion.DELETE(request())]) {
    assert.equal(response.status, 500); assert.doesNotMatch(await response.text(), /SYNTHETIC_STORAGE_SECRET/);
  }
});

for (const failure of ['authentication', 'storage'] as const) {
  for (const method of ['POST', 'DELETE'] as const) {
    test(`account ${method} contains rejected ${failure} errors`, async () => {
      authThrows = failure === 'authentication';
      storageFailure = failure === 'storage' ? 'rejected' : null;
      const handler = deletion[method];
      const response = await handler(request({ confirm: 'DELETE_MY_ACCOUNT' }));
      assert.equal(response.status, 500);
      assert.doesNotMatch(await response.text(), /SYNTHETIC_STORAGE_SECRET/);
      if (failure === 'authentication') {
        assert.equal(serviceCalls, 0);
        assert.equal(calls.length, 0);
      }
    });
  }
}
