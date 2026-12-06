import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { createRequire } from 'node:module';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
let request: () => Promise<{ error: Error | null }> = async () => ({ error: null });
mock.module('./client', { namedExports: { createClient: () => ({ auth: { signOut: () => request() } }) } });
const { beginLocalAuthentication, isLocalLogoutRequested, signOutAndClearLocalSession } = await import('./logout.ts');

async function browser(run: () => Promise<void>) {
  const dom = new JSDOM('', { url: 'https://midas.test' });
  const originals = new Map<string, PropertyDescriptor | undefined>();
  for (const key of ['document', 'localStorage', 'sessionStorage']) {
    originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, value: dom.window[key] });
  }
  try { await beginLocalAuthentication(); await run(); }
  finally {
    await beginLocalAuthentication(); dom.window.close();
    for (const [key, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
}

test('chunked credentials survive async SDK reads; cleanup is targeted and duplicate exits coalesce', async () => browser(async () => {
  document.cookie = 'sb-synthetic-auth-token.0=part0;path=/';
  document.cookie = 'sb-synthetic-auth-token.1=part1;path=/';
  document.cookie = 'midas-cookie-consent=refused;path=/';
  localStorage.setItem('sb-synthetic-auth-token', 'synthetic');
  localStorage.setItem('theme', 'dark');
  sessionStorage.setItem('midas_session_valid', 'true');
  let settle!: () => void, calls = 0;
  request = async () => {
    calls++; await Promise.resolve();
    assert.match(document.cookie, /auth-token\.0=part0/);
    assert.match(document.cookie, /auth-token\.1=part1/);
    await new Promise<void>((resolve) => { settle = resolve; });
    return { error: null };
  };
  const first = signOutAndClearLocalSession();
  assert.equal(signOutAndClearLocalSession(), first);
  await Promise.resolve();
  assert.equal(isLocalLogoutRequested(), true);
  settle(); await first;
  assert.equal(calls, 1);
  assert.doesNotMatch(document.cookie, /auth-token/);
  assert.match(document.cookie, /midas-cookie-consent=refused/);
  assert.equal(localStorage.getItem('sb-synthetic-auth-token'), null);
  assert.equal(localStorage.getItem('theme'), 'dark');
  assert.equal(sessionStorage.getItem('midas_session_valid'), null);
  assert.equal(isLocalLogoutRequested(), true);
}));

for (const outcome of ['reject', 'resolved-error'] as const) {
  test(`${outcome}: local denial persists without claiming server revocation`, async () => browser(async () => {
    document.cookie = 'sb-synthetic-auth-token=synthetic;path=/';
    request = async () => {
      if (outcome === 'reject') throw new Error('synthetic offline');
      return { error: new Error('synthetic revocation failed') };
    };
    assert.equal(await signOutAndClearLocalSession(), undefined);
    assert.doesNotMatch(document.cookie, /auth-token/);
    assert.equal(isLocalLogoutRequested(), true);
  }));
}

test('denied localStorage does not prevent sessionStorage/cookie cleanup or in-memory denial', async () => browser(async () => {
  document.cookie = 'sb-synthetic-auth-token=synthetic;path=/';
  sessionStorage.setItem('midas_session_valid', 'true');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('synthetic denied'); } });
  request = async () => ({ error: null });
  await signOutAndClearLocalSession();
  assert.equal(isLocalLogoutRequested(), true);
  assert.equal(sessionStorage.getItem('midas_session_valid'), null);
  assert.doesNotMatch(document.cookie, /auth-token/);
}));

test('explicit new authentication waits for the old cleanup before permitting a new identity', async () => browser(async () => {
  let settle!: () => void;
  request = () => new Promise((resolve) => { settle = () => resolve({ error: null }); });
  const logout = signOutAndClearLocalSession();
  let allowed = false;
  const login = beginLocalAuthentication().then(() => { allowed = true; });
  await Promise.resolve();
  assert.equal(allowed, false); assert.equal(isLocalLogoutRequested(), true);
  settle(); await logout; await login;
  assert.equal(allowed, true); assert.equal(isLocalLogoutRequested(), false);
}));

test('an older login intent cannot cancel a newer pending logout', async () => browser(async () => {
  let settle!: () => void;
  request = () => new Promise((resolve) => { settle = () => resolve({ error: null }); });
  const login = beginLocalAuthentication();
  const logout = signOutAndClearLocalSession();
  try { assert.equal(await login, false); assert.equal(isLocalLogoutRequested(), true); }
  finally { settle(); await logout; }
}));

test('a login waiting for cleanup retains its explicitly prepared remember/session preferences', async () => browser(async () => {
  let settle!: () => void;
  request = () => new Promise((resolve) => { settle = () => resolve({ error: null }); });
  const logout = signOutAndClearLocalSession();
  localStorage.setItem('midas_remember', 'false');
  sessionStorage.setItem('midas_session_valid', 'true');
  const login = beginLocalAuthentication();
  settle(); await logout; await login;
  assert.equal(localStorage.getItem('midas_remember'), 'false');
  assert.equal(sessionStorage.getItem('midas_session_valid'), 'true');
}));

test('failed SDK cleanup also purges its installed PKCE cookie names and chunks', async () => browser(async () => {
  const names = ['sb-synthetic-auth-token-code-verifier', 'sb-synthetic-auth-token-flow-synthetic-code-verifier.0', 'sb-synthetic-auth-token-flows-code-verifier'];
  for (const name of names) document.cookie = `${name}=synthetic;path=/`;
  document.cookie = 'sb-unrelated-preference=keep;path=/';
  request = async () => { throw new Error('synthetic offline'); };
  await signOutAndClearLocalSession();
  for (const name of names) assert.equal(document.cookie.includes(name), false);
  assert.match(document.cookie, /sb-unrelated-preference=keep/);
}));
