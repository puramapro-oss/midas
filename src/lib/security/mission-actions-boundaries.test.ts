import test from 'node:test';
import assert from 'node:assert/strict';
import { sourceLoader, TestResponse } from '../../../audits/midas-t4-20261012/source-loader.mjs';
const { joinMission, leaveMission, startMission, completeMission, cancelMission } = sourceLoader({})('node_modules/@purama/entraide/src/missions.ts');

const id = '10000000-0000-4000-8000-000000000001';
function scenario({ user = 'B', mode = 'ok', status = 'prete' } = {}) {
  const writes: Record<string, unknown>[] = []; let serviceCalls = 0;
  const loader = sourceLoader({ 'next/server': { NextResponse: TestResponse },
    '@purama/entraide': { joinMission, leaveMission, startMission, completeMission, cancelMission },
    '@/lib/supabase/server': {
      createClient: async () => ({ auth: { getUser: async () => ({ data: { user: user ? { id: user } : null }, error: mode === 'expired' ? {} : null }) } }),
      createServiceClient: () => { serviceCalls++; return { schema: (schema: string) => {
        assert.equal(schema, 'midas');
        return { from: (table: string) => ({ select: () => ({ eq: () => table === 'missions_collectives' ? {
          maybeSingle: async () => ({ data: mode === 'missing' ? null : { id, organizer_id: 'A', min_participants: 2, max_participants: 3, status }, error: mode === 'mission-error' ? { message: 'PRIVATE_SENTINEL' } : null }),
        } : Promise.resolve({ data: [{ user_id: 'A' }, { user_id: 'B' }], error: mode === 'participants-error' ? { message: 'PRIVATE_SENTINEL' } : null }) }) }),
        rpc: async (name: string, args: Record<string, unknown>) => {
          assert.equal(name, 'persist_mission_transition'); writes.push(args);
          return { data: mode !== 'conflict', error: mode === 'persist-error' ? { message: 'PRIVATE_SENTINEL' } : null };
        } };
      } }; },
    } });
  const route = loader('src/app/api/entraide/missions/[id]/actions/route.ts');
  return { writes, get serviceCalls() { return serviceCalls; }, run: (body: unknown = { action: 'leave' }) => route.POST(new Request('https://local.invalid', { method: 'POST', body: JSON.stringify(body) }), { params: Promise.resolve({ id }) }) };
}

test('actions authenticate cookie identity before service access and reject client identity injection', async () => {
  for (const config of [{ user: '' }, { mode: 'expired' }]) {
    const test = scenario(config); const response = await test.run();
    assert.equal(response.status, 401); assert.equal(test.serviceCalls, 0);
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
  }
  const forged = scenario(); assert.equal((await forged.run({ action: 'leave', user_id: 'A' })).status, 400); assert.equal(forged.serviceCalls, 0);
});
test('only the organizer can start, complete or cancel', async () => {
  for (const action of ['start', 'complete', 'cancel']) {
    const run = scenario(); assert.equal((await run.run({ action })).status, 403); assert.equal(run.writes.length, 0);
  }
  const owner = scenario({ user: 'A' }); assert.equal((await owner.run({ action: 'start' })).status, 200);
  assert.equal((owner.writes[0].p_next as { status: string }).status, 'en_cours');
});
test('leave persists only the real actor delta and never overwrites mission metadata', async () => {
  const run = scenario(); assert.equal((await run.run()).status, 200);
  assert.deepEqual((run.writes[0].p_next as { participantIds: string[] }).participantIds, ['A']);
  assert.deepEqual(Object.keys(run.writes[0]).sort(), ['p_expected', 'p_id', 'p_next']);
});
test('missing rows, dependency failures and stale CAS are distinct, private, sanitized outcomes', async () => {
  for (const [mode, expected] of [['missing', 404], ['mission-error', 500], ['participants-error', 500], ['persist-error', 500], ['conflict', 409]] as const) {
    const run = scenario({ mode }); const response = await run.run();
    assert.equal(response.status, expected); assert.doesNotMatch(await response.text(), /PRIVATE_SENTINEL/);
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    if (['missing', 'mission-error', 'participants-error'].includes(mode)) assert.equal(run.writes.length, 0);
  }
});
