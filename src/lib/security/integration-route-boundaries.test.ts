import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { sourceLoader, TestResponse } from '../../../audits/midas-t4-20261012/source-loader.mjs';

const sentinel = 'PRIVATE_DATABASE_SENTINEL';
const draft = { title: 'Analyse collective', description: 'Étude', minParticipants: 2 };
function missions(mode = 'ok', identity = 'user-A') {
  const calls: string[] = [], writes: Record<string, unknown>[] = [];
  let reads = 0;
  const result = (table: string) => {
    reads++;
    if (mode === `throw-${table}`) throw new Error(sentinel);
    return { data: table === 'missions_collectives' ? [{ id: 'mission', organizer_id: 'user-A' }] : [{ mission_id: 'mission', user_id: 'user-B' }], error: mode === `error-${table}` ? { message: sentinel } : null };
  };
  const client = { auth: { getUser: async () => ({ data: { user: mode === 'anon' ? null : { id: identity } }, error: mode === 'expired' || mode === 'revoked' ? { message: sentinel } : null }) },
    schema: (name: string) => {
      assert.equal(name, 'midas'); calls.push('read-client');
      return { from: (table: string) => ({ select: () => ({ in: () => table === 'missions_collectives' ? { order: async () => result(table) } : Promise.resolve().then(() => result(table)) }) }) };
    } };
  const load = sourceLoader({ 'next/server': { NextResponse: TestResponse },
    '@/lib/supabase/server': { createClient: async () => client, createServiceClient: () => {
      calls.push('service'); return { schema: (name: string) => { assert.equal(name, 'midas'); return { rpc: async (name: string, row: Record<string, unknown>) => {
        assert.equal(name, 'create_collective_mission'); writes.push(row);
        if (mode.startsWith('throw-')) throw new Error(sentinel);
        return { error: mode.startsWith('error-') ? { message: sentinel } : null };
      } }; } };
    } }, '@purama/entraide': { createMissionCollective: (input: Record<string, unknown>) => ({ ok: true, mission: { ...input, status: 'ouverte' } }) } });
  const route = load('src/app/api/entraide/missions/route.ts');
  return { calls, writes, get reads() { return reads; }, get: () => route.GET(), post: (body: unknown = draft) => route.POST(new Request('https://local.test/api/entraide/missions', { method: 'POST', body: JSON.stringify(body) })) };
}
test('missions reject anonymous, expired and revoked sessions before any privileged or data access', async () => {
  for (const mode of ['anon', 'expired', 'revoked']) {
    const run = missions(mode);
    for (const response of [await run.get(), await run.post()]) {
      assert.equal(response.status, 401); assert.equal(response.headers.get('cache-control'), 'private, no-store');
    }
    assert.deepEqual(run.calls, []); assert.equal(run.reads, 0); assert.equal(run.writes.length, 0);
  }
});
test('missions follow authenticated read policy and bind all writes to the cookie identity', async () => {
  for (const identity of ['user-A', 'user-B']) {
    const read = missions('ok', identity); const response = await read.get(); assert.equal(response.status, 200);
    assert.equal((await response.json()).missions[0].missions_collectives_participants[0].user_id, 'user-B');
    assert.deepEqual(read.calls, ['read-client']);
    const write = missions('ok', identity); assert.equal((await write.post()).status, 201);
    assert.deepEqual(write.calls, ['service']); assert.equal(write.writes.length, 1); assert.equal(write.writes[0].p_organizer, identity);
    const forged = missions('ok', identity); assert.equal((await forged.post({ ...draft, organizer_id: 'forged' })).status, 400); assert.deepEqual(forged.calls, []);
  }
});
test('all missions read/write failures are explicit, private and sanitized', async () => {
  const logs: unknown[][] = []; const logger = mock.method(console, 'error', (...args: unknown[]) => { logs.push(args); });
  try {
    for (const table of ['missions_collectives', 'missions_collectives_participants']) for (const prefix of ['throw', 'error']) {
      const run = missions(`${prefix}-${table}`);
      for (const response of [await run.get(), await run.post()]) {
        assert.equal(response.status, 500); assert.doesNotMatch(await response.text(), /PRIVATE_DATABASE_SENTINEL/);
        assert.equal(response.headers.get('cache-control'), 'private, no-store');
      }
    }
    assert.deepEqual(logs, []);
  } finally { logger.mock.restore(); }
});
test('financer exceptions are sanitized and anonymous writes never acquire a service client', async () => {
  const body = { type_profil: 'particulier', situation: 'salarie', departement: '75' };
  for (const mode of ['anon', 'auth-throw', 'service-throw', 'query-throw']) {
    let serviceCalls = 0;
    const load = sourceLoader({ 'next/server': { NextResponse: TestResponse }, 'next/headers': { cookies: async () => ({ getAll: () => [] }) },
      '@/lib/supabase/request-client': { createReadOnlyServerClient: () => ({ auth: { getUser: async () => { if (mode === 'auth-throw') throw new Error(sentinel); return { data: { user: mode === 'anon' ? null : { id: 'user-A' } } }; } } }) },
      '@supabase/supabase-js': { createClient: () => {
        serviceCalls++; if (mode === 'service-throw') throw new Error(sentinel);
        return { from: () => { throw new Error(sentinel); } };
      } } });
    const route = load('src/app/api/financer/route.ts');
    const post = await route.POST(new Request('https://local.test/api/financer', { method: 'POST', body: JSON.stringify(body) }));
    assert.equal(post.status, mode === 'anon' ? 401 : 500); assert.doesNotMatch(await post.text(), /PRIVATE_DATABASE_SENTINEL/);
    if (mode === 'anon' || mode === 'auth-throw') assert.equal(serviceCalls, 0);
    const get = await route.GET(new Request('https://local.test/api/financer'));
    assert.equal(get.status, 500); assert.doesNotMatch(await get.text(), /PRIVATE_DATABASE_SENTINEL/);
  }
});
