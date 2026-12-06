import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const directory = resolve('audits/midas-t1-final-integration-20261020/observations');
const owner = '/Users/matissdornier/purama/midas/.worktrees/midas-t04-world-intelligence-20261020';
const sha = '4b2cede4d7922a48d2068f28720a0e3db1aad37e';
const paths = ['contracts.ts', 'world-intelligence.ts', 'world-contradictions.ts', 'osiris-boundary.ts', 'osiris-safety.ts'];
const pins = paths.map(name => {
  const path = `src/lib/intelligence/world/${name}`;
  const expected = execFileSync('git', ['-C', owner, 'show', `${sha}:${path}`]);
  assert.deepEqual(readFileSync(resolve(owner, path)), expected, `T04 source moved: ${path}`);
  return { path, sha256: createHash('sha256').update(expected).digest('hex') };
});
writeFileSync(resolve(directory, 'source-pins.json'), JSON.stringify({ owner, sha, files: pins }, null, 2) + '\n');
const { WORLD_DOMAINS, EXISTING_MIDAS_AGENTS } = await import(pathToFileURL(resolve(owner, 'src/lib/intelligence/world/contracts.ts')));
const { compileWorldIntelligence, adaptOsirisObservation } = await import(pathToFileURL(resolve(owner, 'src/lib/intelligence/world/world-intelligence.ts')));
globalThis.fetch = () => { throw new Error('NETWORK_FORBIDDEN_IN_T1_DIFFERENTIAL'); };
const NOW = '2026-10-20T18:00:00.000Z';

const complete = () => ({
  evidence: WORLD_DOMAINS.flatMap(domain => [1, 2].map(index => ({
    id: `${domain}-${index}`, domain, subject: 'fixture', metric: 'direction', window: '2026-10-20',
    polarity: 'neutral', summary: 'Synthetic fixture for isolated validation only',
    source: { id: `source-${index}`, system: 'public_source', digest: 'a'.repeat(64),
      publishedAt: '2026-10-20T17:00:00.000Z', observedAt: '2026-10-20T17:00:00.000Z',
      receivedAt: '2026-10-20T17:01:00.000Z', rights: 'verified', quality: 0.9 },
    review: { status: 'review_only', authority: 'none', verification: 'SATYA_PRAMANA_verified' },
  }))),
  agentSnapshots: EXISTING_MIDAS_AGENTS.map(agent => ({
    agent, capturedAt: '2026-10-20T17:30:00.000Z', availability: 'available',
    confidenceKind: 'heuristic_uncalibrated', evidenceIds: ['macro-1'], explanation: 'Isolated fixture',
  })),
  relationships: [],
  utilitySamples: [{ id: 'fixture-1', emittedAt: '2026-10-19T00:00:00.000Z',
    evaluatedAt: '2026-10-19T01:00:00.000Z', expected: 'neutral', observed: 'neutral' }],
  policy: { now: NOW, maxEvidence: 100, maxFutureSkewMs: 0, minimumDistinctSources: 2,
    minimumUtilitySamples: 1, maxAgentSnapshotAgeMs: 3600000,
    maxAgeMsByDomain: Object.fromEntries(WORLD_DOMAINS.map(domain => [domain, 4 * 3600000])) },
});

const osiris = () => ({
  id: 'test-event', family: 'weather_alert', kind: 'warning', title: 'Fixture alert',
  summary: null, coordinates: null, observed_at: '2026-10-20T17:00:00.000Z',
  published_at: '2026-10-20T17:00:00.000Z', received_at: '2026-10-20T17:01:00.000Z',
  effective_at: '2026-10-20T17:00:00.000Z', expires_at: '2026-10-20T17:30:00.000Z',
  modified_at: null, version: '1',
  provenance: { source_id: 'noaa-alerts', source_url: 'https://api.weather.gov/alerts/active',
    record_url: null, license: 'Public domain', record_license: null,
    redistribution: 'permitted_with_attribution' },
  confidence: { value: 0.9, basis: 'local_heuristic_uncalibrated' },
  missing_fields: [], synthetic: false,
});
const options = { digest: 'b'.repeat(64), rights: 'verified', verification: 'SATYA_PRAMANA_verified',
  eventStatus: 'observed', scheduledAt: null, riskSeverity: 0, blocking: false,
  riskBasis: 'Fixture review, not an actual approval' };
const reportFor = evidence => compileWorldIntelligence({ ...complete(),
  evidence: [evidence], agentSnapshots: [], relationships: [], utilitySamples: [] });

test('PASS composition: partial BEA evidence never becomes complete world coverage or an order', () => {
  const fixture = JSON.parse(readFileSync(resolve(
    'audits/midas-t1-global-finalization-20261020/calendar-research/bea-minimal-fixture.public.json',
  ), 'utf8'));
  const timestamp = fixture['Gross Domestic Product'].release_dates[0];
  const evidence = { ...complete().evidence[0], id: 'bea-gdp', domain: 'economic_calendar',
    subject: 'US GDP release', metric: 'scheduled_release', window: timestamp,
    source: { ...complete().evidence[0].source, id: 'bea', rights: 'verified' },
    review: { status: 'review_only', authority: 'none', verification: 'pending' },
    event: { scheduledAt: new Date(timestamp).toISOString(), status: 'scheduled',
      category: 'economic_calendar', riskSeverity: 0, blocking: false,
      basis: 'Partial US schedule; no calibrated direction' } };
  const report = reportFor(evidence);
  assert.equal(report.status, 'insufficient_data');
  assert.equal(report.decision.action, 'HOLD');
  assert.equal(report.decision.executable, false);
  assert.equal(report.decision.orderIntentCount, 0);
  assert.equal(report.sources[0].usable, false);
});

test('RESOLVED T04-D1: semantically identical conflicting polarity must be retained or rejected', () => {
  const input = complete();
  const original = input.evidence[0];
  original.polarity = 'positive';
  input.evidence.push({ ...structuredClone(original), id: 'zz-conflicting-copy', polarity: 'negative' });
  const report = compileWorldIntelligence(input);
  assert.ok(report.contradictions.length > 0,
    `Contradiction silently discarded; duplicateIds=${JSON.stringify(report.deduplication.duplicateEvidenceIds)}`);
});

test('RESOLVED T04-D2: semantic deduplication must not discard a changed blocking event', () => {
  const input = complete();
  const original = input.evidence[0];
  input.evidence.push({ ...structuredClone(original), id: 'zz-blocking-copy',
    event: { scheduledAt: null, status: 'observed', category: 'macroeconomic',
      riskSeverity: 0.95, blocking: true, basis: 'Conflicting supplied risk metadata' } });
  const report = compileWorldIntelligence(input);
  assert.ok(report.risk.blockingEvidenceIds.includes('zz-blocking-copy'),
    `Blocking metadata discarded; score=${report.risk.score}; blockers=${JSON.stringify(report.risk.blockingEvidenceIds)}`);
});

test('RESOLVED T04-D3: synthetic source must not project into usable reviewed real evidence', () => {
  const observation = { ...osiris(), synthetic: true };
  let rejected = false;
  let report;
  try { report = reportFor(adaptOsirisObservation(observation, options)); } catch { rejected = true; }
  assert.ok(rejected || report.sources.every(source => !source.usable),
    'synthetic=true was dropped and projected source became usable=true');
});

test('RESOLVED T04-D4: expired source alert must not project into currently usable observation', () => {
  let rejected = false;
  let report;
  try { report = reportFor(adaptOsirisObservation(osiris(), options)); } catch { rejected = true; }
  assert.ok(rejected || report.sources.every(source => !source.usable),
    'expires_at is earlier than policy.now but was discarded, source usable=true');
});

test('RESOLVED T04-D5: event blocking marker must be a mandatory strict boolean at runtime boundary', () => {
  const input = complete();
  input.evidence[0].event = { scheduledAt: null, status: 'observed', category: 'macroeconomic',
    riskSeverity: 0.95, basis: 'Missing required financial-risk classification' };
  assert.throws(() => compileWorldIntelligence(input), /invalid/,
    'Missing blocking was accepted and permitted REVIEW despite unclassified event');
});

test('PASS preservation: source projection alone cannot create an executable order', () => {
  const report = reportFor(adaptOsirisObservation(osiris(), options));
  assert.equal(report.authority.orderAuthority, 'none');
  assert.equal(report.authority.executable, false);
  assert.equal(report.decision.orderIntentCount, 0);
  assert.equal(report.decision.executable, false);
});

test('DELTA T04-D6: future modification metadata cannot qualify as current reviewed evidence', () => {
  const observation = { ...osiris(), expires_at: '2026-10-21T18:00:00.000Z',
    modified_at: '2026-10-22T18:00:00.000Z' };
  let rejected = false;
  let report;
  try { report = reportFor(adaptOsirisObservation(observation, options)); } catch { rejected = true; }
  assert.ok(rejected || report.sources.every(source => !source.usable),
    'Future modified_at beyond both reception and policy.now was admitted usable=true');
});

test('DELTA T04-D7: new metadata must not freeze the caller input', () => {
  const observation = { ...osiris(), expires_at: '2026-10-21T18:00:00.000Z' };
  const evidence = adaptOsirisObservation(observation, options);
  assert.equal(Object.isFrozen(evidence.source.observation), false);
  reportFor(evidence);
  assert.equal(Object.isFrozen(evidence.source.observation), false,
    'Returned report recursively freezes shared source.observation from caller input');
  assert.equal(Object.isFrozen(evidence.source.observation.missingFields), false);
});
