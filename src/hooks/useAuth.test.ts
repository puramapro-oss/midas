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
const profiles = new Map<string, ReturnType<typeof deferred<ProfileResult>>>();
const client = {
  auth: {
    getSession: () => sessionRead(),
    onAuthStateChange: (callback: typeof authCallback) => { authCallback = callback; return { data: { subscription: { unsubscribe() {} } } }; },
    signOut: async () => { currentSession = null; authCallback('SIGNED_OUT', null); },
  },
  from: () => ({ select: () => ({ eq: (_key: string, id: string) => ({ single: () => {
    const pending = deferred<ProfileResult>(); profiles.set(id, pending); return pending.promise;
  } }) }) }),
};
mock.module('@/lib/supabase/client', { namedExports: { createClient: () => client } });
const { useAuth } = await import('./useAuth.ts');
const session = (id: string) => ({ user: { id, email: `${id}@example.invalid` } });

async function harness(run: (read: () => ReturnType<typeof useAuth>, dom: TestDOM) => Promise<void>, storageDenied = false) {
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
    profiles.clear(); currentSession = null; sessionRead = async () => ({ data: { session: currentSession } });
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
test('unavailable browser storage still settles anonymous auth without an unhandled rejection', async () => {
  await harness(async (read) => { assert.equal(read().loading, false); assert.equal(read().user, null); }, true);
});
