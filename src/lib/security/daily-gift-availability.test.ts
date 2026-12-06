import test from 'node:test';
import assert from 'node:assert/strict';
import { sourceLoader, TestResponse } from '../../../audits/midas-t4-20261012/source-loader.mjs';

test('daily gift never claims availability or writes when auth/profile cannot be verified', async () => {
  for (const mode of ['anonymous', 'revoked', 'missing', 'database-error']) {
    let reads = 0;
    const client = {
      auth: { getUser: async () => ({ data: { user: mode === 'anonymous' ? null : { id: 'A' } }, error: mode === 'revoked' ? {} : null }) },
      schema: () => ({ from: () => ({ select: () => ({ eq: () => ({ single: async () => {
        reads++; return { data: mode === 'database-error' ? { daily_gift_streak: 10 } : null, error: mode === 'database-error' ? { message: 'PRIVATE_SENTINEL' } : null };
      } }) }) }) }),
    };
    const route = sourceLoader({ 'next/server': { NextResponse: TestResponse }, '@/lib/supabase/server': { createClient: async () => client } })('src/app/api/daily-gift/route.ts');
    for (const response of [await route.GET(), await route.POST()]) {
      assert.equal(response.status, ['anonymous', 'revoked'].includes(mode) ? 401 : 503);
      assert.equal(response.headers.get('cache-control'), 'private, no-store');
      assert.doesNotMatch(await response.text(), /PRIVATE_SENTINEL|"available":true/);
    }
    assert.equal(reads, ['anonymous', 'revoked'].includes(mode) ? 0 : 2);
  }
});
