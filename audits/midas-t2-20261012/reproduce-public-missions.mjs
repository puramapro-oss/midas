// Diagnostic of an unowned route. A successful run CONFIRMS the open defect;
// it is not a passing security regression. All data and errors are synthetic.
import assert from 'node:assert/strict';
import { mock } from 'node:test';
let authCalls = 0;
let failStorage = false;
const query = (table) => {
  const result = table.endsWith('_participants')
    ? [{ mission_id: 'synthetic-mission', user_id: 'synthetic-b', joined_at: '2026-01-01' }]
    : [{ id: 'synthetic-mission', organizer_id: 'synthetic-a', title: 'Synthetic mission' }];
  const chain = {
    select: () => chain, in: () => chain, order: () => chain,
    then: (resolve) => resolve({ data: result, error: failStorage ? new Error('SYNTHETIC_PRIVATE_STORAGE_SENTINEL') : null }),
  };
  return chain;
};
mock.module('@/lib/supabase/server', { namedExports: { createServiceClient: async () => ({
  from: query, auth: { getUser: async () => { authCalls++; return { data: { user: null } }; } },
}) } });
mock.module('@purama/entraide', { namedExports: { createMissionCollective: () => { throw new Error('unexpected mutation'); } } });
const { GET } = await import('../../src/app/api/entraide/missions/route.ts');
const response = await GET();
const body = await response.json();
assert.equal(response.status, 200); assert.equal(authCalls, 0);
assert.equal(body.missions[0].organizer_id, 'synthetic-a');
assert.equal(body.missions[0].missions_collectives_participants[0].user_id, 'synthetic-b');
let rawErrorLogged = false;
const originalError = console.error;
try {
  console.error = (...values) => { rawErrorLogged ||= values.some((value) => value instanceof Error && value.message === 'SYNTHETIC_PRIVATE_STORAGE_SENTINEL'); };
  failStorage = true;
  assert.equal((await GET()).status, 500);
} finally { console.error = originalError; }
assert.equal(rawErrorLogged, true);
process.stdout.write(JSON.stringify({ status: 'CONFIRMED_OPEN_DEFECT', route: 'GET /api/entraide/missions', unauthenticated: true, crossAccountIdentifiersReturned: true, rawStorageErrorLogged: true, sourceModified: false, providerAccess: false }) + '\n');
