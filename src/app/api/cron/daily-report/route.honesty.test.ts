import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import type { NextRequest } from 'next/server';

const upserts: Array<Record<string, unknown>> = [];
let upsertError: { message: string } | null = null;
const providerDetail = 'synthetic-private-column-detail';

mock.module('@supabase/supabase-js', { namedExports: { createClient: () => ({
  from(table: string) {
    if (table === 'profiles') {
      return { select: () => ({ gt: async () => ({ data: [{ id: '4560c612-82f2-40cd-8f5f-36c936d4a340' }], error: null }) }) };
    }
    return {
      select: () => ({ eq: () => ({ gte: () => ({ lte: async () => ({
        data: [{ pnl: 50, status: 'closed', side: 'buy', pair: 'BTC/EUR' }],
        error: null,
      }) }) }) }),
      upsert: async (row: Record<string, unknown>) => {
        upserts.push(row);
        return { error: upsertError };
      },
    };
  },
}) } });
mock.module('../../../../lib/cron-auth.ts', { namedExports: { assertCronAuth: () => null } });

process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://fixture.invalid';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'fixture-service-role';

const { GET } = await import('./route.ts');
const request = () => new Request('http://127.0.0.1/api/cron/daily-report') as NextRequest;

test('daily performance stores pnl without inventing a percentage or a failed success', async () => {
  upsertError = null;
  upserts.length = 0;
  const ok = await GET(request());
  const okBody = await ok.json();
  assert.equal(ok.status, 200);
  assert.equal(okBody.success, true);
  assert.equal(okBody.failed, 0);
  assert.equal(upserts[0]?.pnl, 50);
  assert.equal(upserts[0]?.pnl_pct, null);
  assert.equal(ok.headers.get('cache-control'), 'no-store');
  assert.equal(JSON.stringify(okBody).includes('fixture-service-role'), false);

  upsertError = { message: providerDetail };
  const failed = await GET(request());
  const failedBody = await failed.json();
  assert.equal(failed.status, 503);
  assert.equal(failedBody.success, false);
  assert.equal(failedBody.processed, 0);
  assert.equal(failedBody.failed, 1);
  assert.equal(JSON.stringify(failedBody).includes(providerDetail), false);
  assert.equal(failed.headers.get('cache-control'), 'no-store');
});
