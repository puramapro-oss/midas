import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import type { CoordinatorDecision } from '../../agents/types';
import type { OsirisHistoryBatchInput } from './osiris-history-contracts';
import { persistModeObservation, persistOsirisHistoryRun, type OsirisRunRecord, type OsirisRuntimeRepository } from './osiris-runtime';

const SAFE = /^[A-Za-z0-9._:-]{1,128}$/;

class FileRepository implements OsirisRuntimeRepository {
  private readonly root: string;
  constructor(root: string) {
    this.root = root;
    mkdirSync(root, { recursive: true });
    this.discardPartials(root);
  }

  private discardPartials(dir: string): void {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) this.discardPartials(full);
      else if (entry.name.endsWith('.partial')) rmSync(full);
    }
  }

  private ownerFile(ownerId: string, kind: 'runs' | 'observations', name: string): string {
    if (!SAFE.test(ownerId) || !SAFE.test(name)) throw new Error('INVALID_OSIRIS_RUNTIME_IDENTITY');
    const dir = path.join(this.root, 'owners', ownerId, kind);
    mkdirSync(dir, { recursive: true });
    const full = path.join(dir, `${name}.json`);
    const relative = path.relative(this.root, full);
    if (relative.startsWith('..') || path.isAbsolute(relative)) throw new Error('INVALID_OSIRIS_RUNTIME_IDENTITY');
    return full;
  }

  private atomic(file: string, body: string): void {
    const partial = `${file}.partial`;
    writeFileSync(partial, body);
    renameSync(partial, file);
  }

  async insertRun(record: Omit<OsirisRunRecord, 'id'>) {
    const dir = path.dirname(this.ownerFile(record.ownerId, 'runs', 'placeholder'));
    const prior = readdirSync(dir).filter((name) => name.endsWith('.json')).map((name) =>
      JSON.parse(readFileSync(path.join(dir, name), 'utf8')) as OsirisRunRecord)
      .find((run) => run.ownerId === record.ownerId && run.pair === record.pair
        && run.inputSha256 === record.inputSha256 && run.marketAsOf === record.marketAsOf);
    if (prior) {
      const same = JSON.stringify({ ...prior, id: undefined, observedAt: undefined })
        === JSON.stringify({ ...record, observedAt: undefined });
      if (!same) throw new Error('DIVERGENT_RUN_REPLAY');
      return { status: 'replayed' as const, run: prior };
    }
    const sequence = path.join(this.root, 'owners', record.ownerId, 'sequence');
    const next = (existsSync(sequence) ? Number(readFileSync(sequence, 'utf8')) : 0) + 1;
    this.atomic(sequence, String(next));
    const run = { ...structuredClone(record), id: `run-${record.ownerId}-${next}` };
    this.atomic(this.ownerFile(record.ownerId, 'runs', run.id), JSON.stringify(run));
    return { status: 'inserted' as const, run };
  }

  async findRun(ownerId: string, runId: string) {
    const file = this.ownerFile(ownerId, 'runs', runId);
    if (!existsSync(file)) return null;
    const run = JSON.parse(readFileSync(file, 'utf8')) as OsirisRunRecord;
    return run.ownerId === ownerId ? run : null;
  }

  async insertObservation(record: { ownerId: string; runId: string; provider: string; model: string; observedAt: number; decision: CoordinatorDecision }) {
    const file = this.ownerFile(record.ownerId, 'observations', `${record.runId}--${record.provider}--${record.model}`);
    const body = JSON.stringify(record);
    if (existsSync(file)) {
      if (readFileSync(file, 'utf8') !== body) throw new Error('DIVERGENT_OBSERVATION_REPLAY');
      return 'replayed' as const;
    }
    this.atomic(file, body);
    return 'inserted' as const;
  }
}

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
      projection: { domain: 'cross_market', polarity: 'neutral', summary: 'Fixture synthetique isolee.', quality: 1 } }] };
}

const decision = (pair = 'BTC/USDT'): CoordinatorDecision => ({ action: 'hold', pair, composite_score: 0, confidence: 0,
  entry_price: 0, stop_loss: 0, take_profit: 0, position_size_pct: 0, strategy: 'education_only', reasoning: 'fixture',
  agent_results: [], risk_reward_ratio: 0, approved_by_shield: false, created_at: Date.parse('2026-10-28T09:00:00Z'),
  analysis_evidence: { availability: 'available', confidence_kind: 'heuristic_uncalibrated', completion_verified: false,
    model_status: 'returned_unverified', price_state: 'not_applicable_education_only', latency: { local_total_ms: 1, provider_ms: null } } });

test('a reopened file repository keeps owner isolation and drops a crashed partial', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'midas-osiris-file-'));
  try {
    const first = new FileRepository(dir);
    const left = await persistOsirisHistoryRun({ ownerId: 'owner-a', pair: 'BTC/USDT', batch: fixtureBatch() }, first);
    const right = await persistOsirisHistoryRun({ ownerId: 'owner-b', pair: 'BTC/USDT', batch: fixtureBatch() }, first);
    assert.notEqual(left.runId, right.runId);
    assert.equal(left.orderIntentCount, 0);
    assert.equal(right.executable, false);
    const runs = path.join(dir, 'owners', 'owner-a', 'runs');
    writeFileSync(path.join(runs, 'crashed.json.partial'), '{');
    const reopened = new FileRepository(dir);
    assert.equal(existsSync(path.join(runs, 'crashed.json.partial')), false);
    const replay = await persistOsirisHistoryRun({ ownerId: 'owner-a', pair: 'BTC/USDT', batch: fixtureBatch() }, reopened);
    assert.equal(replay.status, 'replayed');
    assert.equal(replay.runId, left.runId);
    assert.equal(await reopened.findRun('owner-b', left.runId), null);
    const notice = { ownerId: 'owner-a', runId: left.runId, provider: 'synthetic', model: 'coordinator',
      observedAt: Date.now(), decision: decision() };
    assert.equal(await persistModeObservation(notice, reopened), 'inserted');
    assert.equal(await persistModeObservation(notice, reopened), 'replayed');
    await assert.rejects(persistModeObservation({ ...notice, ownerId: 'owner-b' }, reopened), /OWNER_BOUND_RUN_NOT_FOUND/);
    assert.equal(existsSync(path.join(dir, 'owners', 'owner-b', 'observations')), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
