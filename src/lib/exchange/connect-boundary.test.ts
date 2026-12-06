import test from 'node:test';
import assert from 'node:assert/strict';

test('connection registration stays unverified/inactive; unknown write has no fallback insertion', async t => {
  let countUnknown = false; let writeUnknown = false; const writes: Record<string, unknown>[] = [];
  t.mock.module('next/headers', { namedExports: { cookies: async () => ({ getAll: () => [] }) } });
  t.mock.module('@/lib/exchange/encryption', { namedExports: { encrypt: () => ({ encrypted: 'synthetic-encrypted', iv: 'synthetic-iv' }) } });
  const client = { auth: { getUser: async () => ({ data: { user: { id: 'synthetic' } } }) }, from: (table: string) => {
    let writing = false;
    const query = {
      select: () => query, eq: () => query,
      upsert: (value: Record<string, unknown>) => { writing = true; writes.push(value); return query; },
      insert: () => { throw new Error('Unexpected fallback insertion'); },
      single: async () => table === 'profiles' ? { data: { id: 'synthetic', role: 'user', plan: 'free' } }
        : { data: writeUnknown ? null : writes.at(-1), error: writeUnknown ? { code: '08006' } : null },
      then: (resolve: (value: unknown) => void) => resolve(writing ? {} : { count: countUnknown ? null : 0, error: null }),
    }; return query;
  } };
  t.mock.module('@/lib/supabase/request-client', { namedExports: { createReadOnlyServerClient: () => client } });
  const { POST } = await import('../../app/api/exchange/connect/route.ts');
  const request = () => new Request('http://localhost/api/exchange/connect', { method: 'POST', body: JSON.stringify({ exchange: 'kraken', apiKey: 'synthetic-key', apiSecret: 'synthetic-secret', isTestnet: false }) });
  const disabled = await POST(new Request('http://localhost/api/exchange/connect', { method: 'POST', body: JSON.stringify({ exchange: 'binance', apiKey: 'synthetic-key', apiSecret: 'synthetic-secret', isTestnet: false }) }));
  assert.equal(disabled.status, 400); assert.equal(writes.length, 0);
  const good = await POST(request()); assert.equal(good.status, 200);
  assert.equal((await good.json()).verification, 'unverified'); assert.equal(writes.length, 1);
  assert.equal(writes[0].is_active, false); assert.deepEqual(writes[0].permissions, []);
  writeUnknown = true; const unknown = await POST(request()); assert.equal(unknown.status, 503); assert.equal((await unknown.json()).verification, 'unknown'); assert.equal(writes.length, 2);
  countUnknown = true; assert.equal((await POST(request()).then(r => r.status)), 503); assert.equal(writes.length, 2);
});
