import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sourceLoader, TestResponse } from '../../../audits/midas-t4-20261012/source-loader.mjs';

const secret = 'SYNTHETIC_PROVIDER_PRIVATE_DETAIL';
const userA = '00000000-0000-4000-8000-000000000001';
const notificationId = '00000000-0000-4000-8000-000000000002';
type Call = { table: string; filters: [string, unknown][]; mutation?: unknown };
function harness(mode = 'ok', userId: string | null = userA) {
  const calls: Call[] = []; const stripeCalls: unknown[] = [];
  const from = (table: string) => {
    const call: Call = { table, filters: [] }; calls.push(call);
    const result = () => {
      if (mode === 'db-throw') throw new Error(secret);
      const error = mode === 'db-error' || (mode === 'write-error' && call.mutation) ? { message: secret } : null;
      const data = mode === 'missing' ? null : table === 'profiles' ? { stripe_customer_id: 'cus_synthetic' }
        : table === 'notifications' ? [{ id: notificationId, read: false }] : { user_id: userId, marketing: false };
      return Promise.resolve({ data, error });
    };
    const q = {
      select() { return q; }, eq(k: string, v: unknown) { call.filters.push([k, v]); return q; },
      in(k: string, v: unknown) { call.filters.push([k, v]); return q; },
      not() { return q; },
      order() { return q; }, limit() { return q; },
      update(value: unknown) { call.mutation = value; return q; },
      insert(value: unknown) { call.mutation = value; return q; },
      upsert(value: unknown) { call.mutation = value; return q; },
      single: result, maybeSingle: result,
      then(onFulfilled: (v: unknown) => unknown, onRejected: (v: unknown) => unknown) { return result().then(onFulfilled, onRejected); },
    }; return q;
  };
  const client = { from, schema: () => ({ from }), auth: { getUser: async () => ({
    data: { user: userId ? { id: userId } : null }, error: mode === 'auth-error' ? { message: secret } : null,
  }) } };
  const load = sourceLoader({ 'next/server': { NextResponse: TestResponse },
    'next/headers': { cookies: async () => ({ getAll: () => [] }) },
    '@/lib/supabase/request-client': { createReadOnlyServerClient: () => client },
    '@/lib/supabase/server': { createClient: async () => client },
    stripe: { default: class { billingPortal = { sessions: { create: async (body: unknown) => {
      stripeCalls.push(body); if (mode === 'stripe-error') throw new Error(secret);
      return { url: 'https://billing.stripe.test/synthetic' };
    } } }; } },
  }, { NEXT_PUBLIC_SITE_URL: 'https://midas.test' });
  return { load, calls, stripeCalls };
}
function request(body: unknown) {
  return new Request('https://midas.test/api/notifications', { method: 'PATCH', body: JSON.stringify(body) }) as never;
}
for (const mode of ['stripe-error', 'db-error', 'db-throw', 'auth-error']) {
  test(`portal rejects ${mode} without exposing provider detail`, async () => {
    const h = harness(mode); const response = await h.load('src/app/api/stripe/portal/route.ts').POST();
    assert.ok(response.status >= 400);
    assert.doesNotMatch(await response.text(), new RegExp(secret));
    assert.match(response.headers.get('cache-control') ?? '', /private.*no-store/);
    assert.equal(h.stripeCalls.length, mode === 'stripe-error' ? 1 : 0);
  });
}
test('portal uses only the authenticated customer; anonymous requests never reach Stripe', async () => {
  for (const id of [userA, notificationId, null]) {
    const h = harness('ok', id); const response = await h.load('src/app/api/stripe/portal/route.ts').POST();
    assert.equal(response.status, id ? 200 : 401);
    assert.equal(h.stripeCalls.length, id ? 1 : 0);
    if (id) assert.deepEqual(h.calls[0].filters, [['id', id]]);
  }
});
for (const body of [{}, { ids: [] }, { all: false }, { ids: ['not-a-uuid'] }, { all: true, user_id: 'other' }]) {
  test(`notifications reject ambiguous selection ${JSON.stringify(body)} without mutation`, async () => {
    const h = harness(); const r = await h.load('src/app/api/notifications/route.ts').PATCH(request(body));
    assert.equal(r.status, 400); assert.equal(h.calls.length, 0);
  });
}
test('notifications malformed JSON never becomes mark-all', async () => {
  const h = harness(); const r = await h.load('src/app/api/notifications/route.ts').PATCH(new Request('https://midas.test/api/notifications', { method: 'PATCH', body: '{' }));
  assert.equal(r.status, 400); assert.equal(h.calls.length, 0);
});
test('notifications preserve owner filter for explicit selections and mark-all', async () => {
  for (const id of [userA, notificationId]) for (const body of [{ ids: [notificationId] }, { all: true }]) {
    const h = harness('ok', id); const r = await h.load('src/app/api/notifications/route.ts').PATCH(request(body));
    assert.equal(r.status, 200); assert.deepEqual(h.calls[0].filters[0], ['user_id', id]);
    if ('ids' in body) assert.deepEqual(h.calls[0].filters[1], ['id', [notificationId]]);
  }
});
for (const path of ['src/app/api/notifications/route.ts', 'src/app/api/notifications/preferences/route.ts']) {
  for (const mode of ['db-error', 'db-throw', 'auth-error']) {
    test(`${path} ${mode} fails closed without sensitive errors`, async () => {
      for (const method of ['GET', 'PATCH']) {
        const h = harness(mode); const r = await h.load(path)[method](request(path.includes('preferences') ? { marketing: false } : { all: true }));
        assert.ok(r.status >= 400); assert.doesNotMatch(await r.text(), new RegExp(secret));
        assert.match(r.headers.get('cache-control') ?? '', /private.*no-store/);
        if (method === 'GET') assert.equal(h.calls.filter(c => c.mutation).length, 0);
      }
    });
  }
}
test('preferences do not acknowledge a failed write as success', async () => {
  const h = harness('write-error'); const r = await h.load('src/app/api/notifications/preferences/route.ts').PATCH(request({ marketing: false }));
  assert.equal(r.status, 500); assert.doesNotMatch(await r.text(), new RegExp(secret));
});
test('preferences cannot overwrite another identity', async () => {
  const h = harness(); const r = await h.load('src/app/api/notifications/preferences/route.ts').PATCH(request({ marketing: false, user_id: notificationId }));
  assert.equal(r.status, 400); assert.equal(h.calls.length, 0);
});
