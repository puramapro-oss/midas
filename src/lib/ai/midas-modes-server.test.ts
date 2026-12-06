import assert from 'node:assert/strict';
import { beforeEach, mock, test } from 'node:test';

const state = { runOwner: 'owner-a', requested: [] as Array<[string,string]>, runError: false, observationError: false };
mock.module('@/lib/supabase/server', { namedExports: { createServiceClient: () => ({ schema: () => ({ from: (table: string) => {
  const builder = {
    select: () => builder,
    eq: (field: string, value: string) => { state.requested.push([field, value]); return builder; },
    order: () => builder,
    limit: () => builder,
    maybeSingle: async () => state.runError ? { data: null, error: new Error('PRIVATE_RUN') } : { data: {
      id: 'run-a', owner_id: state.runOwner, pair: 'BTC/USDT', input_sha256: 'a'.repeat(64),
      market_as_of: '2026-10-28T09:00:00Z', bridge_as_of: '2026-10-28T09:00:00Z', observed_at: '2026-10-28T09:01:00Z',
      input_kind: 'synthetic', connection_state: 'connected', error_code: null }, error: null },
    then: (resolve: (value: unknown) => unknown) => resolve(state.observationError ? { data: null, error: new Error('PRIVATE_OBSERVATION') } : {
      data: table === 'mode_observations' ? [{ owner_id: state.runOwner, run_id: 'run-a', provider: 'synthetic', model: 'coordinator',
        observed_at: '2026-10-28T09:02:00Z', decision: { action: 'hold', pair: 'BTC/USDT', composite_score: 0, confidence: 0,
          entry_price: 0, stop_loss: 0, take_profit: 0, position_size_pct: 0, strategy: 'education_only', reasoning: 'private',
          agent_results: [{ agent_name: 'technical', signal: 'neutral', score: 0, confidence: 0, reasoning: 'private', data: { available: true }, timestamp: '2026-10-28T09:01:30Z' }],
          risk_reward_ratio: 0, approved_by_shield: false, created_at: Date.parse('2026-10-28T09:01:00Z'),
          analysis_evidence: { availability: 'available', confidence_kind: 'heuristic_uncalibrated', completion_verified: false,
            model_status: 'returned_unverified', price_state: 'not_applicable_education_only', latency: { local_total_ms: 1, provider_ms: null } } } }] : [], error: null }),
  }; return builder;
} }) }) } });
const { loadMidasModesView } = await import('./midas-modes-server');

beforeEach(() => { state.runOwner = 'owner-a'; state.requested = []; state.runError = false; state.observationError = false; });

test('MIDAS loader filters both reads by owner and reconstructs Date observations', async () => {
  const view = await loadMidasModesView('owner-a', Date.parse('2026-10-28T09:05:00Z'));
  assert.deepEqual(state.requested.filter(([field]) => field === 'owner_id'), [['owner_id','owner-a'], ['owner_id','owner-a']]);
  assert.equal(view.connection.state, 'connected'); assert.equal(view.modes[0].receipt.status, 'analysis_only');
  assert.equal(view.modes[0].receipt.rows.length, 1); assert.doesNotMatch(JSON.stringify(view), /private/);
});

test('MIDAS loader fails closed on a stale run', async () => {
  const view = await loadMidasModesView('owner-a', Date.parse('2026-10-28T10:00:01Z'));
  assert.ok(state.requested.some(value => value[0] === 'owner_id' && value[1] === 'owner-a'));
  assert.deepEqual(view.connection, { state: 'unavailable', errorCode: 'STALE_OR_INVALID_RUN', observedAt: null });
  assert.ok(view.modes.every(mode => mode.receipt.status === 'unavailable'));
});

test('MIDAS loader exposes database failures only as bounded loader errors', async t => {
  await t.test('run read', async () => { state.runError = true;
    await assert.rejects(loadMidasModesView('owner-a', Date.parse('2026-10-28T09:05:00Z')), /MODE_VIEW_RUN_READ_FAILED/); });
  state.runError = false;
  await t.test('observation read', async () => { state.observationError = true;
    await assert.rejects(loadMidasModesView('owner-a', Date.parse('2026-10-28T09:05:00Z')), /MODE_VIEW_OBSERVATION_READ_FAILED/); });
});
