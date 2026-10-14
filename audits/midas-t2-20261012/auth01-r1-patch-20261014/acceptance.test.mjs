// Captured LoginContent runtime, synthetic transport only; no browser or provider.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const variant = process.env.T2_AUTH01_VARIANT ?? 'patched';
assert.ok(['base', 'patched'].includes(variant));
const source = readFileSync(new URL(`./${variant}/src/app/login/page.tsx`, import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: {
  module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
  jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
} }).outputText;
const A = { user: { id: 'synthetic-A' }, access_token: 'synthetic-bearer-A' };
const B = { user: { id: 'synthetic-B' }, access_token: 'synthetic-bearer-B' };
const authState = session => ({ user: session?.user ?? null, session, loading: false });
const tick = () => new Promise(resolve => setImmediate(resolve));
globalThis.fetch = async () => { throw new Error('NETWORK_FORBIDDEN'); };

function platform() {
  const authListeners = new Set(), logoutListeners = new Set();
  const p = { session: A, forced: false, forbiddenCalls: 0, authListeners, logoutListeners };
  p.client = { auth: new Proxy({}, { get(_target, method) {
    if (method === 'onAuthStateChange') return callback => {
      authListeners.add(callback);
      return { data: { subscription: { unsubscribe() { authListeners.delete(callback); } } } };
    };
    return () => { p.forbiddenCalls++; throw new Error(`SDK_SESSION_MUTATION_OR_VERIFICATION_FORBIDDEN:${String(method)}`); };
  } }) };
  p.emit = (event, session) => { p.session = session; for (const callback of authListeners) callback(event, session); };
  p.logout = () => { p.forced = true; for (const callback of logoutListeners) callback(); };
  return p;
}

function mount({ auth = authState(A), shared = platform(), next = '/dashboard', formLoading = false } = {}) {
  const requests = [], redirects = [], effects = [], cleanups = [];
  let stateIndex = 0, resolveResponse, rejectResponse;
  const response = new Promise((resolve, reject) => { resolveResponse = resolve; rejectResponse = reject; });
  // A base page never fetches, but rejected fixture transport must still be handled.
  void response.catch(() => {});
  const dependencies = {
    react: {
      useEffect: callback => effects.push(callback),
      useState: initial => [stateIndex++ === 3 ? formLoading : initial, () => {}],
      Suspense: 'suspense',
    },
    'react/jsx-runtime': { jsx: () => null, jsxs: () => null },
    'next/navigation': {
      useRouter: () => ({ replace: path => redirects.push(path) }),
      useSearchParams: () => new URLSearchParams({ next }),
    },
    'next/link': () => null,
    'framer-motion': { motion: new Proxy({}, { get: () => 'motion' }) },
    'lucide-react': {}, 'zod/v4': require('zod/v4'), sonner: { toast: {} },
    '@/hooks/useAuth': { useAuth: () => auth },
    '@/lib/supabase/client': { createClient: () => shared.client },
    '@/lib/supabase/logout': {
      isLocalLogoutRequested: () => shared.forced,
      subscribeToLocalLogout: callback => {
        shared.logoutListeners.add(callback);
        return () => shared.logoutListeners.delete(callback);
      },
    },
  };
  const module = { exports: {} };
  vm.runInNewContext(compiled + '\nexports.mount = LoginContent;', {
    module, exports: module.exports, AbortController,
    process: { env: { NEXT_PUBLIC_SUPABASE_URL: 'https://synthetic-auth.invalid', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'synthetic-anon' } },
    fetch: (url, options) => { requests.push({ url, options }); return response; },
    require: name => {
      if (Object.hasOwn(dependencies, name)) return dependencies[name];
      throw new Error(`UNMOCKED_MODULE:${name}`);
    },
  }, { timeout: 1000 });
  module.exports.mount();
  for (const effect of effects) {
    const cleanup = effect();
    if (cleanup) cleanups.push(cleanup);
  }
  return {
    shared, requests, redirects,
    cleanup() { for (const fn of cleanups) fn(); },
    async reply(body = A.user, status = 200) { resolveResponse(Response.json(body, { status })); await tick(); },
    async malformed() { resolveResponse(new Response('{')); await tick(); },
    async reject() { rejectResponse(new Error('synthetic unavailable')); await tick(); },
  };
}

test('R1 revoked fresh stored session stays on login after remote 401', async () => {
  const app = mount();
  await app.reply({ code: 'session_not_found' }, 401);
  assert.deepEqual(app.redirects, []);
  assert.equal(app.shared.session, A);
  assert.equal(app.shared.forbiddenCalls, 0);
  app.cleanup();
});

test('valid current bearer resumes only after successful remote verification', async () => {
  const app = mount({ next: '/dashboard/paper?view=open' });
  assert.deepEqual(app.redirects, []);
  assert.equal(app.requests.length, 1);
  const { url, options } = app.requests[0];
  assert.equal(url, 'https://synthetic-auth.invalid/auth/v1/user');
  assert.equal(options.headers.Authorization, `Bearer ${A.access_token}`);
  assert.equal(options.headers.apikey, 'synthetic-anon');
  assert.equal(options.credentials, 'omit');
  assert.equal(options.cache, 'no-store');
  assert.equal(options.redirect, 'error');
  assert.ok(!JSON.stringify(options).includes('refresh_token'));
  await app.reply();
  assert.deepEqual(app.redirects, ['/dashboard/paper?view=open']);
  assert.equal(app.shared.forbiddenCalls, 0);
  app.cleanup();
});

test('403, 500, malformed JSON and unavailable transport leave the form usable', async () => {
  for (const failure of [403, 500, 'malformed', 'network']) {
    const app = mount();
    if (typeof failure === 'number') await app.reply({}, failure);
    else if (failure === 'malformed') await app.malformed();
    else await app.reject();
    assert.deepEqual(app.redirects, []);
    assert.equal(app.shared.session, A);
    assert.equal(app.shared.forbiddenCalls, 0);
    app.cleanup();
  }
});

test('remote identity must match the locally displayed user', async () => {
  const app = mount();
  await app.reply(B.user);
  assert.deepEqual(app.redirects, []);
  app.cleanup();
});

for (const lateStatus of [200, 401]) test(`late A ${lateStatus} cannot redirect or clear B, even when transport ignores abort`, async () => {
  const shared = platform(), a = mount({ shared });
  shared.emit('SIGNED_IN', B);
  const b = mount({ shared, auth: authState(B) });
  await b.reply(B.user);
  await a.reply(lateStatus === 200 ? A.user : { code: 'session_not_found' }, lateStatus);
  assert.deepEqual(a.redirects, []);
  assert.deepEqual(b.redirects, ['/dashboard']);
  assert.equal(shared.session, B);
  assert.equal(shared.forbiddenCalls, 0);
  assert.equal(a.requests[0].options.signal.aborted, true);
  a.cleanup(); b.cleanup();
  assert.equal(shared.authListeners.size, 0);
  assert.equal(shared.logoutListeners.size, 0);
});

test('same-user token rotation invalidates the old response and permits the new one', async () => {
  const shared = platform(), old = mount({ shared });
  const rotated = { ...A, access_token: 'synthetic-bearer-A-rotated' };
  shared.emit('TOKEN_REFRESHED', rotated);
  const current = mount({ shared, auth: authState(rotated) });
  await old.reply(); await current.reply();
  assert.deepEqual(old.redirects, []);
  assert.deepEqual(current.redirects, ['/dashboard']);
  assert.equal(shared.session, rotated);
  old.cleanup(); current.cleanup();
});

test('local logout invalidates a late success before any SDK SIGNED_OUT event', async () => {
  const app = mount();
  app.shared.logout();
  await app.reply();
  assert.deepEqual(app.redirects, []);
  assert.equal(app.requests[0].options.signal.aborted, true);
  assert.equal(app.shared.forbiddenCalls, 0);
  app.cleanup();
});

test('SDK SIGNED_OUT invalidates a late success without a storage flag', async () => {
  const app = mount();
  app.shared.emit('SIGNED_OUT', null);
  await app.reply();
  assert.deepEqual(app.redirects, []);
  assert.equal(app.shared.session, null);
  app.cleanup();
});

test('unmount cancels the verifier and drops a late success', async () => {
  const app = mount();
  app.cleanup();
  await app.reply();
  assert.deepEqual(app.redirects, []);
  assert.equal(app.shared.authListeners.size, 0);
  assert.equal(app.shared.logoutListeners.size, 0);
});

test('loading, absent session/user and forced logout never start verification', () => {
  for (const options of [
    { auth: { ...authState(A), loading: true } }, { formLoading: true },
    { auth: authState(null) }, { auth: { ...authState(A), session: null } },
    { auth: { ...authState(A), user: null } }, { shared: { ...platform(), forced: true } },
  ]) {
    const app = mount(options);
    assert.deepEqual(app.redirects, []);
    assert.equal(app.requests.length, 0);
    app.cleanup();
  }
});

test('verified resumption preserves next URL validation', async () => {
  for (const next of ['//evil.invalid', '/\\evil.invalid', 'https://evil.invalid', '/\nevil.invalid']) {
    const app = mount({ next });
    await app.reply();
    assert.deepEqual(app.redirects, ['/dashboard']);
    app.cleanup();
  }
});
