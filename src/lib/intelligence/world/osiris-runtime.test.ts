import assert from 'node:assert/strict';
import test from 'node:test';
import type { CoordinatorDecision } from '../../agents/types';
import type { OsirisHistoryBatchInput } from './osiris-history-contracts';
import { persistModeObservation, persistOsirisHistoryRun, type OsirisRunRecord, type OsirisRuntimeRepository } from './osiris-runtime';

function fixtureBatch(): OsirisHistoryBatchInput {
  return { contract: 'osiris.world-history/1', asOf: '2026-10-28T09:00:00Z',
    sources: [{ id: 'public', sourceUrl: 'https://example.org/source', recordUrl: 'https://example.org/record',
      license: 'public test fixture', recordLicense: null, redistribution: 'permitted', rights: 'verified',
      verification: 'SATYA_PRAMANA_verified', sensitivity: 'public_aggregate' }],
    signals: [{ record: { id: 'fixture-r1', seriesId: 'fixture', subjectId: 'BTC', metric: 'history', value: 1,
      unit: null, validTime: '2026-10-28T08:00:00Z', publishedAt: '2026-10-28T08:10:00Z', observedAt: '2026-10-28T08:05:00Z',
      evidenceClass: 'fact', availability: 'available', revision: 1, supersedes: null, sourceRefs: ['public'], assumptions: [],
      geometry: null, metadata: { fixture: 'SYNTHETIC_TEST_FIXTURE' } }, digest: `sha256:${'a'.repeat(64)}`,
      availableAt: '2026-10-28T08:11:00Z', freshUntil: '2026-10-29T00:00:00Z', kind: 'observed_fact',
      projection: { domain: 'cross_market', polarity: 'neutral', summary: 'Fixture synthétique isolée.', quality: 1 } }] };
}

class MemoryRepository implements OsirisRuntimeRepository {
  runs = new Map<string, OsirisRunRecord>(); observations = new Map<string, string>(); sequence = 0;
  async insertRun(record: Omit<OsirisRunRecord, 'id'>) {
    const prior = [...this.runs.values()].find(run => run.ownerId === record.ownerId && run.pair === record.pair
      && run.inputSha256 === record.inputSha256 && run.marketAsOf === record.marketAsOf);
    if (prior) {
      if (JSON.stringify({ ...prior, id: undefined, observedAt: undefined }) !== JSON.stringify({ ...record, observedAt: undefined }))
        throw new Error('DIVERGENT_RUN_REPLAY');
      return { status: 'replayed' as const, run: prior };
    }
    const run = { ...structuredClone(record), id: `run-${++this.sequence}` }; this.runs.set(run.id, run);
    return { status: 'inserted' as const, run };
  }
  async findRun(ownerId: string, runId: string) { const run = this.runs.get(runId); return run?.ownerId === ownerId ? run : null; }
  async insertObservation(record: { ownerId: string; runId: string; provider: string; model: string; observedAt: number; decision: CoordinatorDecision }) {
    const key = `${record.runId}/${record.provider}/${record.model}`; const body = JSON.stringify(record);
    const prior = this.observations.get(key); if (prior && prior !== body) throw new Error('DIVERGENT_OBSERVATION_REPLAY');
    if (prior) return 'replayed' as const; this.observations.set(key, body); return 'inserted' as const;
  }
}

const decision = (pair = 'BTC/USDT'): CoordinatorDecision => ({ action: 'hold', pair, composite_score: 0, confidence: 0,
  entry_price: 0, stop_loss: 0, take_profit: 0, position_size_pct: 0, strategy: 'education_only', reasoning: 'fixture',
  agent_results: [], risk_reward_ratio: 0, approved_by_shield: false, created_at: Date.parse('2026-10-28T09:00:00Z'),
  analysis_evidence: { availability: 'available', confidence_kind: 'heuristic_uncalibrated', completion_verified: false,
    model_status: 'returned_unverified', price_state: 'not_applicable_education_only', latency: { local_total_ms: 1, provider_ms: null } } });

test('OSIRIS runtime persists only an explicit fixture and replays without order authority', async () => {
  const repository = new MemoryRepository(); const input = { ownerId: 'owner-a', pair: 'BTC/USDT', batch: fixtureBatch() };
  const first = await persistOsirisHistoryRun(input, repository);
  const replay = await persistOsirisHistoryRun(input, repository);
  assert.deepEqual({ status: first.status, action: first.action, orderIntentCount: first.orderIntentCount,
    executable: first.executable, connectionState: first.connectionState },
  { status: 'inserted', action: 'REVIEW', orderIntentCount: 0, executable: false, connectionState: 'connected' });
  assert.equal(replay.status, 'replayed'); assert.equal(replay.runId, first.runId); assert.equal(replay.inputSha256, first.inputSha256);
  assert.match(first.inputSha256, /^[a-f0-9]{64}$/);
});

test('OSIRIS runtime blocks uncontracted real ingestion before repository access', async () => {
  const repository = new MemoryRepository(); const batch = fixtureBatch();
  const real = { ...batch, signals: [{ ...batch.signals[0], record: { ...batch.signals[0].record, metadata: {} } }] };
  await assert.rejects(persistOsirisHistoryRun({ ownerId: 'owner-a', pair: 'BTC/USDT', batch: real }, repository), /BLOCKED_RETENTION_CONTRACT/);
  assert.equal(repository.runs.size, 0);
});

test('OSIRIS observations remain owner-bound, fail-closed and idempotent', async () => {
  const repository = new MemoryRepository();
  const run = await persistOsirisHistoryRun({ ownerId: 'owner-a', pair: 'BTC/USDT', batch: fixtureBatch() }, repository);
  const input = { ownerId: 'owner-a', runId: run.runId, provider: 'synthetic', model: 'coordinator',
    observedAt: Date.now(), decision: decision() };
  assert.equal(await persistModeObservation(input, repository), 'inserted');
  assert.equal(await persistModeObservation(input, repository), 'replayed');
  await assert.rejects(persistModeObservation({ ...input, ownerId: 'owner-b' }, repository), /OWNER_BOUND_RUN_NOT_FOUND/);
  await assert.rejects(persistModeObservation({ ...input, decision: { ...decision(), action: 'buy' } }, repository), /DECISION_NOT_FAIL_CLOSED/);
});

test('concurrent fixture runs from two owners do not share a run or a command', async () => {
  const repository = new MemoryRepository();
  const [left, right] = await Promise.all([
    persistOsirisHistoryRun({ ownerId: 'owner-a', pair: 'BTC/USDT', batch: fixtureBatch() }, repository),
    persistOsirisHistoryRun({ ownerId: 'owner-b', pair: 'BTC/USDT', batch: fixtureBatch() }, repository),
  ]);
  assert.notEqual(left.runId, right.runId);
  assert.equal(left.orderIntentCount, 0);
  assert.equal(right.executable, false);
  assert.equal(repository.runs.size, 2);
  await assert.rejects(persistModeObservation({
    ownerId: 'owner-b', runId: left.runId, provider: 'synthetic', model: 'coordinator',
    observedAt: Date.now(), decision: decision(),
  }, repository), /OWNER_BOUND_RUN_NOT_FOUND/);
  assert.equal(repository.observations.size, 0);
});
