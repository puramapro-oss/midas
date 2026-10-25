import assert from 'node:assert/strict';
import test from 'node:test';
import { WORLD_DOMAINS, type WorldIntelligenceInput } from './contracts.ts';
import {
  adaptOsirisHistoryForMidas,
  type OsirisHistoricalSignalInput,
  type OsirisHistoryBatchInput,
} from './osiris-history-boundary.ts';
import { compileWorldIntelligence } from './world-intelligence.ts';

const DIGEST_A = `sha256:${'a'.repeat(64)}`;
const DIGEST_B = `sha256:${'b'.repeat(64)}`;

function signal(overrides: Partial<OsirisHistoricalSignalInput> = {}): OsirisHistoricalSignalInput {
  const base: OsirisHistoricalSignalInput = {
    record: {
      id: 'gdp-fr-2026q2-r1', seriesId: 'gdp-fr-quarterly', subjectId: 'FR', metric: 'real_gdp_growth',
      value: 0.3, unit: 'percent', validTime: '2026-06-30T23:59:59+02:00',
      publishedAt: '2026-07-30T07:30:00-04:00', observedAt: '2026-07-30T07:00:00-04:00',
      evidenceClass: 'fact', availability: 'available', revision: 1, supersedes: null,
      sourceRefs: ['bea-public'], assumptions: [], geometry: null, metadata: {},
    },
    digest: DIGEST_A, availableAt: '2026-07-30T12:00:00Z', freshUntil: '2026-11-01T00:00:00Z',
    kind: 'observed_fact', projection: {
      domain: 'macro', polarity: 'positive', summary: 'Croissance observee, non predictive.', quality: 0.9,
    },
  };
  return { ...base, ...overrides };
}

function batch(signals: readonly OsirisHistoricalSignalInput[]): OsirisHistoryBatchInput {
  return {
    contract: 'osiris.world-history/1', asOf: '2026-08-01T12:00:00+02:00', signals,
    sources: [{
      id: 'bea-public', sourceUrl: 'https://www.bea.gov/', recordUrl: 'https://www.bea.gov/data/gdp',
      license: 'US Government public data; attribution retained', recordLicense: null,
      redistribution: 'permitted_with_attribution', rights: 'verified',
      verification: 'SATYA_PRAMANA_verified', sensitivity: 'public_economic',
    }],
  };
}

function compile(evidence: ReturnType<typeof adaptOsirisHistoryForMidas>['evidence']) {
  return compileWorldIntelligence({
    evidence, agentSnapshots: [], relationships: [], utilitySamples: [],
    policy: {
      now: '2026-08-01T10:00:00.000Z', maxEvidence: 10, maxFutureSkewMs: 0,
      minimumDistinctSources: 1, minimumUtilitySamples: 1,
      maxAgeMsByDomain: Object.fromEntries(WORLD_DOMAINS.map((domain) => [domain, 7 * 24 * 60 * 60_000])),
    } as WorldIntelligenceInput['policy'],
  });
}

test('preserve version, provenance, license, zones and non-executable authority', () => {
  const result = adaptOsirisHistoryForMidas(batch([signal()]));
  assert.equal(result.asOf, '2026-08-01T10:00:00.000Z');
  assert.equal(result.decision.action, 'REVIEW');
  assert.equal(result.decision.orderIntentCount, 0);
  assert.equal(result.evidence[0].source.observedAt, '2026-07-30T11:00:00.000Z');
  assert.equal(result.evidence[0].source.observation?.version, 'osiris.world-history/1:gdp-fr-2026q2-r1:r1');
  assert.equal(result.traces[0].sources[0].license, 'US Government public data; attribution retained');
  assert.equal(result.traces[0].kind, 'observed_fact');
  assert.equal(result.evidence[0].review.authority, 'none');
  assert.equal(Object.isFrozen(result.traces[0].sources[0]), true);
});

test('selects the latest visible revision without leaking a later publication', () => {
  const first = signal();
  const second = signal({
    record: {
      ...first.record, id: 'gdp-fr-2026q2-r2', revision: 2, supersedes: first.record.id,
      publishedAt: '2026-08-10T10:00:00Z', observedAt: '2026-08-10T09:00:00Z', value: 0.2,
    },
    digest: DIGEST_B, availableAt: '2026-08-10T10:01:00Z', freshUntil: '2026-12-01T00:00:00Z',
  });
  const result = adaptOsirisHistoryForMidas(batch([first, second]));
  assert.deepEqual(result.traces.map((trace) => trace.recordId), ['gdp-fr-2026q2-r1']);
  assert.deepEqual(result.exclusions, [{ recordId: 'gdp-fr-2026q2-r2', reason: 'published_after_cutoff' }]);
});

test('deduplicates identical records and refuses conflicts or broken revision chains', () => {
  const item = signal();
  const result = adaptOsirisHistoryForMidas(batch([item, item]));
  assert.deepEqual(result.deduplication, {
    receivedCount: 2, uniqueCount: 1, duplicateRecordIds: ['gdp-fr-2026q2-r1'],
  });
  assert.throws(() => adaptOsirisHistoryForMidas(batch([
    item, signal({ projection: { ...item.projection, quality: 0.8 } }),
  ])), /conflicting_duplicate_record/);
  assert.throws(() => adaptOsirisHistoryForMidas(batch([signal({
    record: { ...item.record, id: 'orphan-r2', revision: 2, supersedes: 'missing-r1' },
  })])), /invalid_revision_chain/);
});

test('keeps facts, reconstructions, predictions and simulations strictly separated', () => {
  const base = signal();
  for (const [evidenceClass, kind] of [
    ['hypothesis', 'reconstruction'], ['prediction', 'prediction'], ['simulation', 'simulation'],
  ] as const) {
    const derived = signal({
      record: {
        ...base.record, id: `${kind}-1`, seriesId: `${kind}-series`, evidenceClass,
        assumptions: [`explicit ${kind} assumption`],
      },
      kind,
    });
    const result = adaptOsirisHistoryForMidas(batch([derived]));
    assert.equal(result.traces[0].kind, kind);
    assert.equal(result.evidence[0].source.observation?.synthetic, true);
    assert.deepEqual(result.evidence[0].source.observation?.missingFields, [`evidence_class:${evidenceClass}`]);
    assert.equal(result.decision.action, 'HOLD');
    assert.match(result.decision.reasons.join(','), /non_observed_evidence/);
    assert.equal(compile(result.evidence).decision.action, 'HOLD');
  }
  assert.throws(() => adaptOsirisHistoryForMidas(batch([signal({
    kind: 'simulation',
  })])), /invalid_evidence_class/);
});

test('gaps, stale data, unverified rights and missing licences remain HOLD in MIDAS', () => {
  const partial = signal({
    record: { ...signal().record, availability: 'partial' }, freshUntil: '2026-08-01T09:59:59Z',
  });
  const result = adaptOsirisHistoryForMidas(batch([partial]));
  assert.equal(result.decision.action, 'HOLD');
  assert.deepEqual(result.decision.reasons, ['historical_gap', 'stale_history']);
  const report = compile(result.evidence);
  assert.equal(report.sources[0].usable, false);
  assert.equal(report.decision.action, 'HOLD');
  assert.equal(report.decision.orderIntentCount, 0);
  assert.throws(() => adaptOsirisHistoryForMidas({
    ...batch([signal()]),
    sources: [{ ...batch([]).sources[0], redistribution: 'record_license_required', recordLicense: null }],
  }), /missing_record_license/);

  const freshnessUnknown = adaptOsirisHistoryForMidas(batch([signal({ freshUntil: null })]));
  assert.equal(freshnessUnknown.decision.action, 'HOLD');
  assert.deepEqual(freshnessUnknown.decision.reasons, ['freshness_not_declared']);
  assert.deepEqual(freshnessUnknown.evidence[0].source.observation?.missingFields, ['fresh_until']);
  assert.equal(compile(freshnessUnknown.evidence).decision.action, 'HOLD');
});

test('rejects offsetless times, unversioned or untraceable signals and non-public source classes', () => {
  const item = signal();
  assert.throws(() => adaptOsirisHistoryForMidas(batch([signal({
    record: { ...item.record, validTime: '2026-06-30T23:59:59' },
  })])), /invalid_timestamp_zone/);
  assert.throws(() => adaptOsirisHistoryForMidas(batch([signal({ digest: 'not-versioned' })])), /invalid_digest/);
  assert.throws(() => adaptOsirisHistoryForMidas(batch([signal({
    record: { ...item.record, sourceRefs: ['unknown-source'] },
  })])), /unknown_source_ref/);
  assert.throws(() => adaptOsirisHistoryForMidas(batch([signal({
    record: { ...item.record, sourceRefs: [] },
  })])), /missing_sources/);
  assert.throws(() => adaptOsirisHistoryForMidas({
    ...batch([item]),
    sources: [{ ...batch([]).sources[0], sensitivity: 'private_person' as 'public_event' }],
  }), /invalid_source_contract/);
  assert.throws(() => adaptOsirisHistoryForMidas({
    ...batch([item]),
    sources: [{ ...batch([]).sources[0], sourceUrl: 'https://127.0.0.1/private' }],
  }), /private_source_url/);
});

test('excludes valid, published or available information beyond the backtest cutoff', () => {
  const item = signal();
  const cases: [Partial<OsirisHistoricalSignalInput>, string][] = [
    [{
      record: {
        ...item.record, validTime: '2026-08-02T00:00:00Z',
        observedAt: '2026-08-02T00:01:00Z', publishedAt: '2026-08-02T00:02:00Z',
      },
      availableAt: '2026-08-02T00:03:00Z', freshUntil: '2026-08-09T00:03:00Z',
    }, 'valid_after_cutoff'],
    [{ record: { ...item.record, publishedAt: '2026-08-02T00:00:00Z', observedAt: '2026-08-01T09:00:00Z' }, availableAt: '2026-08-02T00:01:00Z' }, 'published_after_cutoff'],
    [{ availableAt: '2026-08-02T00:00:00Z' }, 'available_after_cutoff'],
  ];
  for (const [override, reason] of cases) {
    const result = adaptOsirisHistoryForMidas(batch([signal(override)]));
    assert.equal(result.evidence.length, 0);
    assert.equal(result.exclusions[0].reason, reason);
    assert.deepEqual(result.decision, {
      action: 'HOLD', orderIntentCount: 0, executable: false, reasons: ['no_history_available_at_cutoff'],
    });
  }
});
