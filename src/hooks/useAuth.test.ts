import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { createRequire } from 'node:module';
import { createElement, act } from 'react';
import { createRoot } from 'react-dom/client';

interface TestDOM { window: Window & typeof globalThis }
const { JSDOM } = createRequire(import.meta.url)('jsdom') as {
  JSDOM: new (html: string, options: { url: string }) => TestDOM;
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}
type FakeSession = { user: { id: string; email: string } } | null;
type ProfileResult = { data: { id: string; role?: string } | null; error: Error | null };
let currentSession: FakeSession = null;
let sessionRead = async () => ({ data: { session: currentSession } });
let authCallback: (event: string, session: FakeSession) => unknown;
let signOutRequest = async () => {};
let signInRequest = async (): Promise<{ error: Error | null }> => ({ error: null });
const profiles = new Map<string, ReturnType<typeof deferred<ProfileResult>>>();
const client = {
  auth: {
    signInWithPassword: () => signInRequest(),
    getSession: () => sessionRead(),
    onAuthStateChange: (callback: typeof authCallback) => { authCallback = callback; return { data: { subscription: { unsubscribe() {} } } }; },
    signOut: async () => { await signOutRequest(); currentSession = null; authCallback('SIGNED_OUT', null); return { error: null }; },
  },
  from: () => ({ select: () => ({ eq: (_key: string, id: string) => ({ single: () => {
    const pending = deferred<ProfileResult>(); profiles.set(id, pending); return pending.promise;
  } }) }) }),
};
mock.module('@/lib/supabase/client', { namedExports: { createClient: () => client } });
const { useAuth } = await import('./useAuth.ts');
const { beginLocalAuthentication } = await import('../lib/supabase/logout.ts');
const { signOutAndClearLocalSession } = await import('../lib/supabase/logout.ts');
const session = (id: string) => ({ user: { id, email: `${id}@example.invalid` } });

async function harness(run: (read: () => ReturnType<typeof useAuth>, dom: TestDOM) => Promise<void>, storageDenied = false) {
  await beginLocalAuthentication();
  const dom = new JSDOM('<div id="root"></div>', { url: 'https://midas.test' });
  const originalDescriptors = new Map<string, PropertyDescriptor | undefined>();
  for (const [key, value] of Object.entries({ window: dom.window, document: dom.window.document, localStorage: dom.window.localStorage, sessionStorage: dom.window.sessionStorage, IS_REACT_ACT_ENVIRONMENT: true })) {
    originalDescriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  if (storageDenied) dom.window.Storage.prototype.getItem = () => { throw new Error('synthetic storage denied'); };
  let value!: ReturnType<typeof useAuth>;
  function Probe() { value = useAuth(); return null; }
  const root = createRoot(dom.window.document.getElementById('root')!);
  try {
    await act(async () => root.render(createElement(Probe)));
    await run(() => value, dom);
  } finally {
    await act(async () => root.unmount()); dom.window.close();
    for (const [key, descriptor] of originalDescriptors) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
    profiles.clear(); currentSession = null; sessionRead = async () => ({ data: { session: currentSession } }); signOutRequest = async () => {};
    signInRequest = async () => ({ error: null });
  }
}
test('a late profile cannot restore admin permissions after signOut', async () => {
  currentSession = session('synthetic-a');
  await harness(async (read) => {
    const pending = profiles.get('synthetic-a')!;
    await act(async () => read().signOut());
    await act(async () => pending.resolve({ data: { id: 'synthetic-a', role: 'admin' }, error: null }));
    assert.equal(read().user, null); assert.equal(read().profile, null); assert.equal(read().isAdmin, false);
  });
});
test('a late A profile cannot replace B, including when B storage fails', async () => {
  currentSession = session('synthetic-a');
  await harness(async (read) => {
    const a = profiles.get('synthetic-a')!;
    await act(async () => { void authCallback('SIGNED_IN', session('synthetic-b')); });
    await act(async () => profiles.get('synthetic-b')!.resolve({ data: null, error: new Error('synthetic unavailable') }));
    await act(async () => a.resolve({ data: { id: 'synthetic-a', role: 'admin' }, error: null }));
    assert.equal(read().user?.id, 'synthetic-b'); assert.equal(read().profile, null); assert.equal(read().isAdmin, false);
  });
});
test('refetch clears a revoked or expired local session and profile', async () => {
  currentSession = session('synthetic-a');
  await harness(async (read) => {
    await act(async () => profiles.get('synthetic-a')!.resolve({ data: { id: 'synthetic-a', role: 'admin' }, error: null }));
    currentSession = null;
    await act(async () => read().refetch());
    assert.equal(read().user, null); assert.equal(read().profile, null); assert.equal(read().session, null);
  });
});
test('a late initial session cannot undo logout', async () => {
  const initial = deferred<{ data: { session: FakeSession } }>(); sessionRead = () => initial.promise;
  await harness(async (read) => {
    await act(async () => read().signOut());
    await act(async () => initial.resolve({ data: { session: session('synthetic-a') } }));
    assert.equal(read().user, null); assert.equal(profiles.size, 0);
  });
});
test('auth callback completes synchronously while its profile is loading', async () => {
  await harness(async () => {
    let result: unknown;
    await act(async () => { result = authCallback('SIGNED_IN', session('synthetic-b')); });
    assert.equal(result, undefined);
    await act(async () => profiles.get('synthetic-b')!.resolve({ data: { id: 'synthetic-b' }, error: null }));
  });
});

test('pending legal acceptance is submitted once and cleared only after every response succeeds', async () => {
  currentSession = session('synthetic-legal');
  await harness(async (_read, dom) => {
    dom.window.localStorage.setItem('midas_pending_legal_accept', 'true');
    const responses = [deferred<Response>(), deferred<Response>(), deferred<Response>()];
    let calls = 0;
    const fetchMock = mock.method(globalThis, 'fetch', () => responses[calls++]!.promise);
    try {
      await act(async () => {
        authCallback('SIGNED_IN', currentSession);
        authCallback('TOKEN_REFRESHED', currentSession);
        await Promise.resolve();
      });
      assert.equal(calls, 3);
      assert.equal(dom.window.localStorage.getItem('midas_pending_legal_accept'), 'true');

      await act(async () => {
        for (const response of responses) response.resolve(new Response(null, { status: 200 }));
        await Promise.all(responses.map(({ promise }) => promise));
        await Promise.resolve();
      });
      assert.equal(dom.window.localStorage.getItem('midas_pending_legal_accept'), null);
    } finally {
      fetchMock.mock.restore();
    }
  });
});
test('unavailable browser storage still settles anonymous auth without an unhandled rejection', async () => {
  await harness(async (read) => { assert.equal(read().loading, false); assert.equal(read().user, null); }, true);
});

test('logout preserves SDK cookies until the request settles, then clears only auth storage', async () => {
  await harness(async (read, dom) => {
    dom.window.document.cookie = 'sb-synthetic-auth-token=synthetic-session;path=/';
    dom.window.document.cookie = 'midas-cookie-consent=refused;path=/';
    const pending = deferred<void>();
    let cookiesAtRequest = '';
    signOutRequest = async () => { await Promise.resolve(); cookiesAtRequest = dom.window.document.cookie; await pending.promise; };
    let logout!: Promise<void>;
    await act(async () => { logout = read().signOut(); });
    try {
      assert.match(cookiesAtRequest, /sb-synthetic-auth-token=synthetic-session/);
      assert.match(dom.window.document.cookie, /sb-synthetic-auth-token/);
    } finally { await act(async () => { pending.resolve(); await logout; }); }
    assert.doesNotMatch(dom.window.document.cookie, /sb-synthetic-auth-token/);
    assert.match(dom.window.document.cookie, /midas-cookie-consent=refused/);
  });
});

test('a token refresh while logout waits cannot restore the user or profile', async () => {
  currentSession = session('synthetic-a');
  await harness(async (read) => {
    const pending = deferred<void>(); signOutRequest = () => pending.promise;
    let logout!: Promise<void>;
    await act(async () => { logout = read().signOut(); });
    try {
      await act(async () => { void authCallback('TOKEN_REFRESHED', session('synthetic-a')); });
      assert.equal(read().user, null); assert.equal(read().profile, null);
    } finally { await act(async () => { pending.resolve(); await logout; }); }
  });
});

test('a component logout immediately invalidates every mounted auth instance', async () => {
  currentSession = session('synthetic-a');
  await harness(async (read, dom) => {
    let second!: ReturnType<typeof useAuth>;
    function SecondProbe() { second = useAuth(); return null; }
    const container = dom.window.document.createElement('div');
    const root = createRoot(container);
    const pending = deferred<void>(); signOutRequest = () => pending.promise;
    let logout: Promise<void> | undefined;
    try {
      await act(async () => root.render(createElement(SecondProbe)));
      assert.equal(read().user?.id, 'synthetic-a'); assert.equal(second.user?.id, 'synthetic-a');
      await act(async () => { logout = signOutAndClearLocalSession(); });
      assert.equal(read().user, null); assert.equal(second.user, null);
      for (const event of ['INITIAL_SESSION', 'SIGNED_IN', 'TOKEN_REFRESHED']) {
        await act(async () => { assert.equal(authCallback(event, session('synthetic-a')), undefined); });
        assert.equal(second.user, null); assert.equal(second.profile, null);
      }
      await act(async () => { pending.resolve(); await logout; });
      await act(async () => { authCallback('TOKEN_REFRESHED', session('synthetic-a')); });
      assert.equal(second.user, null);
    } finally {
      await act(async () => { pending.resolve(); await logout; root.unmount(); });
    }
  });
});

test('a successful login response arriving after logout cannot claim success or leave new cookies', async () => {
  await harness(async (read, dom) => {
    const pending = deferred<void>();
    signInRequest = async () => {
      await pending.promise;
      dom.window.document.cookie = 'sb-synthetic-auth-token=late;path=/';
      authCallback('SIGNED_IN', session('synthetic-late'));
      return { error: null };
    };
    let login!: ReturnType<ReturnType<typeof useAuth>['signIn']>;
    await act(async () => { login = read().signIn('synthetic@example.invalid', 'synthetic-only'); });
    await act(async () => read().signOut());
    await act(async () => { pending.resolve(); await login; });
    assert.notEqual((await login).error, null);
    assert.equal(read().user, null); assert.equal(read().profile, null);
    assert.doesNotMatch(dom.window.document.cookie, /auth-token/);
  });
});
