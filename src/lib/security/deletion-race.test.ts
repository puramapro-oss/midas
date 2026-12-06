import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sourceLoader, TestResponse } from '../../../audits/midas-t4-20261012/source-loader.mjs';

test('a rescheduled deletion cannot be claimed from a stale due-list snapshot', async () => {
  let deletions = 0; let observedDateFilter = false;
  const snapshot = { id: 'synthetic-request', user_id: 'synthetic-owner', scheduled_for: '2020-01-01T00:00:00.000Z' };
  const currentDate = '2099-01-01T00:00:00.000Z';
  const from = () => {
    let mutation = false; const filters: Record<string, unknown> = {};
    const q = {
      select() { return q; }, update() { mutation = true; return q; },
      eq(k: string, v: unknown) { filters[k] = v; return q; }, lte() { return q; },
      limit: async () => ({ data: [snapshot], error: null }),
      maybeSingle: async () => {
        observedDateFilter = filters.scheduled_for === snapshot.scheduled_for;
        return { data: observedDateFilter && filters.scheduled_for !== currentDate ? null : { id: snapshot.id }, error: null };
      },
      then(done: (value: unknown) => unknown) { return Promise.resolve({ data: null, error: null, mutation }).then(done); },
    }; return q;
  };
  const route = sourceLoader({ 'next/server': { NextResponse: TestResponse },
    '@/lib/cron-auth': { assertCronAuth: () => null },
    '@/lib/legal/db': { getLegalServiceClient: () => ({ from }) },
    '@/lib/supabase/server': { createServiceClient: () => ({ auth: { admin: { deleteUser: async () => {
      deletions++; return { error: null };
    } } } }) },
  })('src/app/api/cron/account-deletion/route.ts');
  const response = await route.POST(new Request('https://local.invalid/api/cron/account-deletion'));
  assert.equal(response.status, 200); assert.equal(deletions, 0); assert.equal(observedDateFilter, true);
});

test('an executing deletion produces a conflict instead of a fabricated new grace period', async () => {
  let called = false;
  const route = sourceLoader({ 'next/server': { NextResponse: TestResponse },
    '@/lib/supabase/server': { createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: 'owner-A' } }, error: null }) } }) },
    '@/lib/legal/db': { getLegalServiceClient: () => ({ rpc: async (name: string, params: Record<string, unknown>) => {
      assert.equal(name, 'schedule_account_deletion'); assert.equal(params.p_user_id, 'owner-A'); called = true;
      return { data: null, error: null };
    } }) },
  })('src/app/api/account/delete/route.ts');
  const r = await route.POST(new Request('https://local.invalid/api/account/delete', { method: 'POST', body: JSON.stringify({ confirm: 'DELETE_MY_ACCOUNT', user_id: 'forged' }) }));
  assert.equal(called, true); assert.equal(r.status, 409); assert.equal((await r.json()).scheduled_for, undefined);
});
