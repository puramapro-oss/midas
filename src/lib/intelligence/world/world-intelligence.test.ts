import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import test from 'node:test';
import {
  EXISTING_MIDAS_AGENTS,
  WORLD_DOMAINS,
  type ExistingAgentSnapshot,
  type ReviewedWorldEvidence,
  type WorldDomain,
  type WorldIntelligenceInput,
} from './contracts.ts';
import { compileWorldIntelligence } from './world-intelligence.ts';

const NOW = '2026-10-20T10:00:00.000Z';

function evidence(domain: WorldDomain, index: number, polarity: ReviewedWorldEvidence['polarity'] = 'neutral'):
ReviewedWorldEvidence {
  return {
    id: `${domain}-${index}`,
    domain,
    subject: domain === 'osiris_events' ? 'public-event-1' : 'world-economy',
    metric: domain === 'osiris_events' ? 'event-severity' : 'direction',
    window: '2026-W43',
    polarity,
    summary: `Fixture ${domain}`,
    source: {
      id: `source-${domain}-${index}`,
      system: domain === 'osiris_events' ? 'OSIRIS' : domain === 'onchain' ? 'authorized_onchain' : 'public_source',
      digest: `sha256:${domain}-${index}`,
      publishedAt: '2026-10-20T08:00:00.000Z',
      observedAt: '2026-10-20T09:00:00.000Z',
      receivedAt: '2026-10-20T09:01:00.000Z',
      rights: 'verified',
      quality: 0.9,
    },
    review: { status: 'review_only', authority: 'none', verification: 'SATYA_PRAMANA_verified' },
  };
}

function agents(evidenceIds: readonly string[]): ExistingAgentSnapshot[] {
  return EXISTING_MIDAS_AGENTS.map((agent) => ({
    agent,
    capturedAt: '2026-10-20T09:30:00.000Z',
    availability: 'available',
    confidenceKind: 'heuristic_uncalibrated',
    evidenceIds: evidenceIds.slice(0, 1),
    explanation: `Snapshot en lecture seule de ${agent}`,
  }));
}

function completeInput(): WorldIntelligenceInput {
  const allEvidence = WORLD_DOMAINS.flatMap((domain) => [evidence(domain, 1), evidence(domain, 2)]);
  return {
    evidence: allEvidence,
    agentSnapshots: agents(allEvidence.map((item) => item.id)),
    relationships: [{
      id: 'relation-1',
      eventEvidenceId: 'osiris_events-1',
      asset: 'ENERGY_BASKET',
      relation: 'unknown',
      rationale: 'Hypothese de revue humaine uniquement',
      supportingEvidenceIds: ['energy-1', 'transport-1'],
      causal: false,
      executable: false,
    }],
    utilitySamples: [
      { id: 'u1', emittedAt: '2026-10-18T00:00:00Z', evaluatedAt: '2026-10-19T00:00:00Z', expected: 'positive', observed: 'positive' },
      { id: 'u2', emittedAt: '2026-10-18T00:00:00Z', evaluatedAt: '2026-10-19T00:00:00Z', expected: 'negative', observed: 'neutral' },
    ],
    policy: {
      now: NOW,
      maxEvidence: 1_000,
      maxFutureSkewMs: 60_000,
      minimumDistinctSources: 2,
      minimumUtilitySamples: 2,
      maxAgeMsByDomain: Object.fromEntries(WORLD_DOMAINS.map((domain) => [domain, 4 * 60 * 60_000])) as Record<WorldDomain, number>,
    },
  };
}


test('couvre les domaines mondiaux et les six agents existants sans autorite financiere', () => {
  const report = compileWorldIntelligence(completeInput());
  assert.equal(report.status, 'complete');
  assert.deepEqual(report.domains.map((item) => item.domain), WORLD_DOMAINS);
  assert.deepEqual(report.agents.present, EXISTING_MIDAS_AGENTS);
  assert.deepEqual(report.agents.missing, []);
  assert.deepEqual(report.authority, {
    mode: 'analysis_only', orderAuthority: 'none', executable: false,
    osirisRole: 'observation_only', iaoRole: 'orchestration_only',
    akashaRole: 'provenance_enrichment_only', smaranaRole: 'durable_history_port_only',
    kartaRole: 'human_review_proposal_only', satyaPramanaRole: 'evidence_verification_only',
  });
  assert.equal(report.relationships[0].causal, false);
  assert.equal(report.relationships[0].executable, false);
  assert.deepEqual(report.decision, {
    action: 'REVIEW', orderIntentCount: 0, executable: false, reasons: ['human_review_required'],
  });
});

test('conserve les preuves contradictoires au lieu de choisir arbitrairement', () => {
  const input = completeInput();
  const first = { ...evidence('inflation', 90, 'positive'), id: 'inflation-up', source: {
    ...evidence('inflation', 90).source, id: 'source-up',
  } };
  const second = { ...evidence('inflation', 91, 'negative'), id: 'inflation-down', source: {
    ...evidence('inflation', 91).source, id: 'source-down',
  } };
  const report = compileWorldIntelligence({ ...input, evidence: [...input.evidence, first, second] });
  assert.deepEqual(report.contradictions.at(-1)?.evidenceIds, ['inflation-down', 'inflation-up']);
  assert.ok(report.explanation.evidenceIds.includes('inflation-up'));
  assert.ok(report.explanation.evidenceIds.includes('inflation-down'));
  assert.equal(report.status, 'degraded');
});

test('rend visibles fraicheur, droits, qualite et verification insuffisants', () => {
  const input = completeInput();
  const stale = {
    ...input.evidence[0],
    source: { ...input.evidence[0].source, observedAt: '2026-10-01T00:00:00Z', rights: 'unknown' as const, quality: 0.2 },
    review: { ...input.evidence[0].review, verification: 'pending' as const },
  };
  const report = compileWorldIntelligence({ ...input, evidence: [stale, ...input.evidence.slice(1)] });
  assert.equal(report.sources.find((row) => row.evidenceId === stale.id)?.fresh, false);
  const macro = report.domains.find((domain) => domain.domain === 'macro');
  assert.equal(macro?.state, 'degraded');
  assert.deepEqual(macro?.reasons, [
    'insufficient_fresh_source_diversity', 'rights_not_verified', 'verification_pending', 'low_quality_evidence',
  ]);
  assert.equal(macro?.distinctSourceCount, 1);
  assert.equal(macro?.totalDistinctSourceCount, 2);
});

test('OSIRIS reste une observation et une relation ne peut devenir executable', () => {
  const input = completeInput();
  assert.throws(() => compileWorldIntelligence({
    ...input,
    relationships: [{ ...input.relationships[0], executable: true as false }],
  }), /invalid_relationship:authority/);
  const report = compileWorldIntelligence(input);
  assert.equal(report.authority.osirisRole, 'observation_only');
  assert.equal(report.authority.orderAuthority, 'none');
  assert.throws(() => compileWorldIntelligence({
    ...input,
    relationships: [{ ...input.relationships[0], eventEvidenceId: 'macro-1' }],
  }), /invalid_relationship:event_domain/);
});

test('refuse doublons, dates futures, references orphelines et volumes non bornes', () => {
  const input = completeInput();
  assert.throws(() => compileWorldIntelligence({ ...input, evidence: [...input.evidence, input.evidence[0]] }), /invalid_evidence:id/);
  assert.throws(() => compileWorldIntelligence({
    ...input,
    evidence: [{ ...input.evidence[0], source: {
      ...input.evidence[0].source,
      observedAt: '2026-10-21T00:00:00Z',
      receivedAt: '2026-10-21T00:01:00Z',
    } }],
    agentSnapshots: [], relationships: [],
  }), /future_evidence/);
  assert.throws(() => compileWorldIntelligence({
    ...input,
    relationships: [{ ...input.relationships[0], supportingEvidenceIds: ['absent'] }],
  }), /invalid_relationship:evidence/);
  assert.throws(() => compileWorldIntelligence({ ...input, policy: { ...input.policy, maxEvidence: 1 } }), /evidence_limit_exceeded/);
  assert.throws(() => compileWorldIntelligence({
    ...input,
    evidence: [{ ...input.evidence[0], review: { status: 'review_only', authority: 'order' as 'none', verification: 'pending' } }],
    agentSnapshots: [], relationships: [],
  }), /invalid_evidence:authority/);
});

test('ne revendique aucune utilite avec un echantillon insuffisant', () => {
  const input = completeInput();
  const report = compileWorldIntelligence({ ...input, utilitySamples: input.utilitySamples.slice(0, 1) });
  assert.equal(report.utility.state, 'insufficient');
  assert.equal(report.utility.directionalHitRate, null);
  assert.match(report.utility.explanation, /aucune performance/);
  assert.equal(report.status, 'degraded');
});

test('refuse les dates civiles impossibles et les horodatages futurs sur toutes les frontieres', () => {
  const input = completeInput();
  assert.throws(() => compileWorldIntelligence({
    ...input,
    evidence: [{ ...input.evidence[0], source: { ...input.evidence[0].source, publishedAt: '2026-02-30T08:00:00Z' } }],
    agentSnapshots: [], relationships: [],
  }), /invalid_timestamp:evidence.*publishedAt/);
  assert.throws(() => compileWorldIntelligence({
    ...input,
    evidence: [{ ...input.evidence[0], source: {
      ...input.evidence[0].source,
      publishedAt: '2026-10-21T08:00:00Z',
      receivedAt: '2026-10-21T08:01:00Z',
    } }],
    agentSnapshots: [], relationships: [],
  }), /future_evidence/);
  assert.throws(() => compileWorldIntelligence({
    ...input,
    agentSnapshots: input.agentSnapshots.map((snapshot, index) => index === 0
      ? { ...snapshot, capturedAt: '2026-10-21T08:00:00Z' } : snapshot),
  }), /future_agent_snapshot/);
  assert.throws(() => compileWorldIntelligence({
    ...input,
    utilitySamples: [{ ...input.utilitySamples[0], evaluatedAt: '2026-10-21T08:00:00Z' }],
  }), /future_utility_sample/);
});

test('degrade les snapshots agents perimes selon la politique injectee', () => {
  const input = completeInput();
  const report = compileWorldIntelligence({
    ...input,
    agentSnapshots: input.agentSnapshots.map((snapshot, index) => index === 0
      ? { ...snapshot, capturedAt: '2026-10-19T00:00:00Z' } : snapshot),
    policy: { ...input.policy, maxAgentSnapshotAgeMs: 4 * 60 * 60_000 },
  });
  assert.equal(report.status, 'degraded');
  assert.deepEqual(report.agents.stale, ['technical']);
  assert.equal(report.decision.action, 'HOLD');
});

test('refuse les agents inconnus et les champs externes non declares', () => {
  const input = completeInput();
  assert.throws(() => compileWorldIntelligence({
    ...input,
    agentSnapshots: [{ ...input.agentSnapshots[0], agent: 'unknown-agent' as ExistingAgentSnapshot['agent'] }],
  }), /invalid_agent_snapshot:agent/);
  assert.throws(() => compileWorldIntelligence({
    ...input,
    relationships: [{ ...input.relationships[0], externalOrderHint: 'BUY' } as typeof input.relationships[number]],
  }), /invalid_contract:relationship.*externalOrderHint/);
});

test('deduplique semantiquement et ne compte que les sources fraiches utilisables', () => {
  const input = completeInput();
  const duplicate = { ...input.evidence[0], id: 'zzz-duplicate' };
  const report = compileWorldIntelligence({ ...input, evidence: [...input.evidence, duplicate] });
  assert.deepEqual(report.deduplication, {
    receivedCount: input.evidence.length + 1,
    includedCount: input.evidence.length,
    duplicateEvidenceIds: ['zzz-duplicate'],
  });
  assert.equal(report.status, 'degraded');
  assert.equal(report.explanation.evidenceIds.includes('zzz-duplicate'), false);
});

test('ne deduplique pas une polarite ou un risque different sous la meme identite source', () => {
  const input = completeInput();
  const original = evidence('inflation', 90, 'positive');
  const opposite = { ...original, id: 'inflation-opposite', polarity: 'negative' as const };
  const scheduled = {
    ...original,
    id: 'inflation-scheduled',
    event: {
      scheduledAt: '2026-10-20T10:30:00Z', status: 'scheduled' as const,
      category: 'macroeconomic' as const, riskSeverity: 0.91, blocking: true,
      basis: 'Publication majeure soumise a revue humaine.',
    },
  };
  const report = compileWorldIntelligence({ ...input, evidence: [...input.evidence, original, opposite, scheduled] });
  assert.ok(report.explanation.evidenceIds.includes(original.id));
  assert.ok(report.explanation.evidenceIds.includes(opposite.id));
  assert.ok(report.explanation.evidenceIds.includes(scheduled.id));
  assert.ok(report.contradictions.some((item) => item.evidenceIds.includes(opposite.id)));
  assert.deepEqual(report.risk.blockingEvidenceIds, [scheduled.id]);
  assert.equal(report.decision.action, 'HOLD');
});

test('les evenements bloques et la volatilite elevee produisent HOLD sans intention ordre', () => {
  const input = completeInput();
  const blocking = {
    ...input.evidence.find((item) => item.domain === 'volatility')!,
    event: {
      scheduledAt: '2026-10-21T12:00:00Z', status: 'scheduled' as const,
      category: 'volatility' as const, riskSeverity: 0.91, blocking: true,
      basis: 'Fenetre macro majeure; revue humaine obligatoire.',
    },
  };
  const report = compileWorldIntelligence({
    ...input,
    evidence: input.evidence.map((item) => item.id === blocking.id ? blocking : item),
  });
  assert.equal(report.risk.score, 91);
  assert.equal(report.risk.level, 'critical');
  assert.deepEqual(report.risk.blockingEvidenceIds, [blocking.id]);
  assert.deepEqual(report.decision, {
    action: 'HOLD', orderIntentCount: 0, executable: false, reasons: ['blocking_event'],
  });
});


test('sortie deterministe, gelee et compilation bornee sous charge locale', () => {
  const input = completeInput();
  const largeEvidence = Array.from({ length: 900 }, (_, index) => evidence(WORLD_DOMAINS[index % WORLD_DOMAINS.length], index + 100));
  const loaded = { ...input, evidence: largeEvidence, agentSnapshots: agents(largeEvidence.map((item) => item.id)), relationships: [] };
  const startedAt = performance.now();
  const first = compileWorldIntelligence(loaded);
  const elapsedMs = performance.now() - startedAt;
  const second = compileWorldIntelligence(loaded);
  assert.deepEqual(first, second);
  assert.equal(Object.isFrozen(first), true);
  assert.equal(Object.isFrozen(first.domains), true);
  assert.equal(Object.isFrozen(loaded.relationships), false);
  assert.equal(Object.isFrozen(loaded.evidence[0]), false);
  assert.ok(elapsedMs < 250, `compilation locale attendue sous 250 ms, obtenue ${elapsedMs.toFixed(2)} ms`);
});
