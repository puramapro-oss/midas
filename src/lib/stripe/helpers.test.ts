import assert from 'node:assert/strict';
import { mock, test } from 'node:test';

const calls: unknown[][] = [];
mock.module('@supabase/supabase-js', { namedExports: { createClient: (...args: unknown[]) => {
  calls.push(args); return {};
} } });
const { getAdminSupabase } = await import('./helpers.ts');

test('billing uses the MIDAS schema and authorized internal production endpoint', () => {
  const before = { ...process.env };
  try {
    process.env.SUPABASE_URL = 'http://midas-auth.internal:8000';
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://midas.test';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'synthetic-service-key';
    getAdminSupabase();
    assert.deepEqual(calls.at(-1), ['http://midas-auth.internal:8000', 'synthetic-service-key', { db: { schema: 'midas' } }]);
  } finally {
    for (const name of ['SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY']) {
      if (before[name] === undefined) delete process.env[name]; else process.env[name] = before[name];
    }
  }
});
