import {
  EXISTING_MIDAS_AGENTS,
  WORLD_DOMAINS,
  type DomainAssessment, type EvidencePolarity, type EventAssetHypothesis,
  type ExistingMidasAgent, type ReviewedWorldEvidence, type SignalUtilityAssessment,
  type SignalUtilitySample, type WorldIntelligenceInput, type WorldIntelligenceReport,
} from './contracts.ts';
import { detectWorldContradictions } from './world-contradictions.ts';
import { observationUsabilityReasons, validateOsirisObservation } from './osiris-safety.ts';

const VALID_POLARITIES = new Set<EvidencePolarity>(['positive', 'negative', 'neutral', 'mixed', 'unknown']);
const DIRECTIONAL_POLARITIES = new Set<string>(['positive', 'negative', 'neutral']);
const EXISTING_AGENT_SET = new Set<string>(EXISTING_MIDAS_AGENTS);
const SOURCE_SYSTEMS = new Set(['OSIRIS', 'AKASHA', 'public_source', 'authorized_onchain']);
const SOURCE_RIGHTS = new Set(['verified', 'restricted', 'unknown']);
const VERIFICATIONS = new Set(['SATYA_PRAMANA_verified', 'pending']);
const EVENT_STATUSES = new Set(['scheduled', 'observed']);
const EVENT_CATEGORIES = new Set(['macroeconomic', 'economic_calendar', 'volatility', 'osiris']);
const ISO_UTC = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?Z$/;

function parseTimestamp(value: string, field: string): number {
  const match = ISO_UTC.exec(value);
  if (!match) throw new Error(`invalid_timestamp:${field}`);
  const [, year, month, day, hour, minute, second, fraction = ''] = match;
  const milliseconds = Number(fraction.padEnd(3, '0'));
  const parsed = Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute), Number(second), milliseconds);
  const exact = new Date(parsed);
  if (exact.getUTCFullYear() !== Number(year)
    || exact.getUTCMonth() !== Number(month) - 1
    || exact.getUTCDate() !== Number(day)
    || exact.getUTCHours() !== Number(hour)
    || exact.getUTCMinutes() !== Number(minute)
    || exact.getUTCSeconds() !== Number(second)
    || exact.getUTCMilliseconds() !== milliseconds) throw new Error(`invalid_timestamp:${field}`);
  return parsed;
}

function assertExactKeys(value: object, allowed: readonly string[], field: string): void {
  const allowedSet = new Set(allowed);
  const unknown = Object.keys(value).find((key) => !allowedSet.has(key));
  if (unknown) throw new Error(`invalid_contract:${field}.${unknown}`);
}

function assertUnitInterval(value: number, field: string): void {
  if (!Number.isFinite(value) || value < 0 || value > 1) throw new Error(`invalid_unit_interval:${field}`);
}

function deepFreeze<T>(value: T): Readonly<T> {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child);
  }
  return value;
}

function semanticEvidenceKey(evidence: ReviewedWorldEvidence): string {
  return JSON.stringify({
    domain: evidence.domain,
    subject: evidence.subject,
    metric: evidence.metric,
    window: evidence.window,
    polarity: evidence.polarity,
    summary: evidence.summary,
    source: evidence.source,
    review: evidence.review,
    event: evidence.event ?? null,
  });
}

function validateEvidence(evidence: ReviewedWorldEvidence, now: number, maxFutureSkewMs: number): void {
  assertExactKeys(evidence, ['id', 'domain', 'subject', 'metric', 'window', 'polarity', 'summary', 'source', 'review', 'event'], `evidence.${evidence.id || 'unknown'}`);
  assertExactKeys(evidence.source, ['id', 'system', 'digest', 'publishedAt', 'observedAt', 'receivedAt', 'rights', 'quality', 'observation'], `evidence.${evidence.id}.source`);
  assertExactKeys(evidence.review, ['status', 'authority', 'verification'], `evidence.${evidence.id}.review`);
  if (!evidence.id || !evidence.source.id || !evidence.source.digest || !evidence.subject || !evidence.metric || !evidence.window) {
    throw new Error(`invalid_evidence:required_field:${evidence.id}`);
  }
  if (!WORLD_DOMAINS.includes(evidence.domain)) throw new Error(`invalid_evidence:domain:${evidence.id}`);
  if (!VALID_POLARITIES.has(evidence.polarity)) throw new Error(`invalid_evidence:polarity:${evidence.id}`);
  if (!SOURCE_SYSTEMS.has(evidence.source.system) || !SOURCE_RIGHTS.has(evidence.source.rights)) {
    throw new Error(`invalid_evidence:source_contract:${evidence.id}`);
  }
  if (evidence.review.status !== 'review_only' || evidence.review.authority !== 'none') {
    throw new Error(`invalid_evidence:authority:${evidence.id}`);
  }
  if (!VERIFICATIONS.has(evidence.review.verification)) throw new Error(`invalid_evidence:verification:${evidence.id}`);
  assertUnitInterval(evidence.source.quality, `evidence.${evidence.id}.quality`);
  const observedAt = parseTimestamp(evidence.source.observedAt, `evidence.${evidence.id}.observedAt`);
  const receivedAt = parseTimestamp(evidence.source.receivedAt, `evidence.${evidence.id}.receivedAt`);
  const publishedAt = evidence.source.publishedAt === null
    ? null : parseTimestamp(evidence.source.publishedAt, `evidence.${evidence.id}.publishedAt`);
  if (receivedAt < observedAt || (publishedAt !== null && receivedAt < publishedAt)) {
    throw new Error(`invalid_evidence:time_order:${evidence.id}`);
  }
  if (observedAt > now + maxFutureSkewMs || receivedAt > now + maxFutureSkewMs
    || (publishedAt !== null && publishedAt > now + maxFutureSkewMs)) throw new Error(`future_evidence:${evidence.id}`);
  if (evidence.event) {
    assertExactKeys(evidence.event, ['scheduledAt', 'status', 'category', 'riskSeverity', 'blocking', 'basis'], `evidence.${evidence.id}.event`);
    if (!EVENT_STATUSES.has(evidence.event.status) || !EVENT_CATEGORIES.has(evidence.event.category)) {
      throw new Error(`invalid_evidence:event_contract:${evidence.id}`);
    }
    assertUnitInterval(evidence.event.riskSeverity, `evidence.${evidence.id}.event.riskSeverity`);
    if (typeof evidence.event.blocking !== 'boolean') throw new Error(`invalid_evidence:event_blocking:${evidence.id}`);
    if (!evidence.event.basis) throw new Error(`invalid_evidence:event_basis:${evidence.id}`);
    if (evidence.event.scheduledAt !== null) {
      const scheduledAt = parseTimestamp(evidence.event.scheduledAt, `evidence.${evidence.id}.event.scheduledAt`);
      if (evidence.event.status === 'observed' && scheduledAt > now + maxFutureSkewMs) {
        throw new Error(`future_observed_event:${evidence.id}`);
      }
    }
  }
  validateOsirisObservation(evidence, parseTimestamp);
}

export function assessWorldSignalUtility(
  samples: readonly SignalUtilitySample[], minimumSamples: number,
  now = Number.POSITIVE_INFINITY, maxFutureSkewMs = 0,
): SignalUtilityAssessment {
  if (!Number.isInteger(minimumSamples) || minimumSamples < 1) throw new Error('invalid_policy:minimumUtilitySamples');
  const seen = new Set<string>();
  let hits = 0;
  let abstentions = 0;
  for (const sample of samples) {
    assertExactKeys(sample, ['id', 'emittedAt', 'evaluatedAt', 'expected', 'observed'], `utility.${sample.id || 'unknown'}`);
    if (!sample.id || seen.has(sample.id)) throw new Error('invalid_utility_sample:id');
    seen.add(sample.id);
    if (!DIRECTIONAL_POLARITIES.has(sample.expected) || !DIRECTIONAL_POLARITIES.has(sample.observed)) {
      throw new Error('invalid_utility_sample:polarity');
    }
    const evaluatedAt = parseTimestamp(sample.evaluatedAt, 'utility.evaluatedAt');
    const emittedAt = parseTimestamp(sample.emittedAt, 'utility.emittedAt');
    if (evaluatedAt < emittedAt) throw new Error('invalid_utility_sample:time_order');
    if (emittedAt > now + maxFutureSkewMs || evaluatedAt > now + maxFutureSkewMs) throw new Error('future_utility_sample');
    if (sample.expected === 'neutral') abstentions++;
    if (sample.expected === sample.observed) hits++;
  }
  const sampleCount = samples.length;
  const sufficient = sampleCount >= minimumSamples;
  return {
    state: sufficient ? 'sufficient' : 'insufficient', sampleCount,
    directionalHitRate: sufficient ? hits / sampleCount : null,
    abstentionRate: sampleCount === 0 ? 0 : abstentions / sampleCount,
    explanation: sufficient
      ? 'Mesure retrospective descriptive; elle ne constitue ni une probabilite calibree ni une autorisation financiere.'
      : `Echantillon insuffisant (${sampleCount}/${minimumSamples}); aucune performance n'est revendiquee.`,
  };
}

function projectRelationship(relationship: EventAssetHypothesis): EventAssetHypothesis {
  return {
    id: relationship.id, eventEvidenceId: relationship.eventEvidenceId, asset: relationship.asset,
    relation: relationship.relation, rationale: relationship.rationale,
    supportingEvidenceIds: [...relationship.supportingEvidenceIds], causal: false, executable: false,
  };
}

export function compileWorldIntelligence(input: WorldIntelligenceInput): WorldIntelligenceReport {
  assertExactKeys(input, ['evidence', 'agentSnapshots', 'relationships', 'utilitySamples', 'policy'], 'input');
  assertExactKeys(input.policy, ['now', 'maxEvidence', 'maxFutureSkewMs', 'minimumDistinctSources', 'minimumUtilitySamples', 'maxAgentSnapshotAgeMs', 'maxAgeMsByDomain'], 'policy');
  const now = parseTimestamp(input.policy.now, 'policy.now');
  if (!Number.isInteger(input.policy.maxEvidence) || input.policy.maxEvidence < 1) throw new Error('invalid_policy:maxEvidence');
  if (input.evidence.length > input.policy.maxEvidence) throw new Error('evidence_limit_exceeded');
  if (!Number.isFinite(input.policy.maxFutureSkewMs) || input.policy.maxFutureSkewMs < 0) throw new Error('invalid_policy:maxFutureSkewMs');
  if (!Number.isInteger(input.policy.minimumDistinctSources) || input.policy.minimumDistinctSources < 1) throw new Error('invalid_policy:minimumDistinctSources');
  const maxAgentSnapshotAgeMs = input.policy.maxAgentSnapshotAgeMs ?? Math.max(...Object.values(input.policy.maxAgeMsByDomain));
  if (!Number.isFinite(maxAgentSnapshotAgeMs) || maxAgentSnapshotAgeMs < 0) throw new Error('invalid_policy:maxAgentSnapshotAgeMs');
  for (const domain of WORLD_DOMAINS) {
    const maxAgeMs = input.policy.maxAgeMsByDomain[domain];
    if (!Number.isFinite(maxAgeMs) || maxAgeMs < 0) throw new Error(`invalid_policy:maxAgeMs:${domain}`);
  }
  assertExactKeys(input.policy.maxAgeMsByDomain, WORLD_DOMAINS, 'policy.maxAgeMsByDomain');

  const rawIds = new Set<string>();
  for (const evidence of input.evidence) {
    validateEvidence(evidence, now, input.policy.maxFutureSkewMs);
    if (rawIds.has(evidence.id)) throw new Error('invalid_evidence:id');
    rawIds.add(evidence.id);
  }
  const included: ReviewedWorldEvidence[] = [];
  const duplicateEvidenceIds: string[] = [];
  const semanticKeys = new Set<string>();
  for (const evidence of [...input.evidence].sort((a, b) => a.id.localeCompare(b.id))) {
    const key = semanticEvidenceKey(evidence);
    if (semanticKeys.has(key)) duplicateEvidenceIds.push(evidence.id);
    else { semanticKeys.add(key); included.push(evidence); }
  }
  const evidenceIds = new Set(included.map((evidence) => evidence.id));
  const sourceRows: WorldIntelligenceReport['sources'][number][] = included.map((evidence) => {
    const observedAt = parseTimestamp(evidence.source.observedAt, `evidence.${evidence.id}.observedAt`);
    const ageMs = Math.max(0, now - observedAt);
    const fresh = ageMs <= input.policy.maxAgeMsByDomain[evidence.domain];
    const observation = evidence.source.observation
      ? { ...evidence.source.observation, missingFields: [...evidence.source.observation.missingFields] }
      : undefined;
    const usabilityReasons = observationUsabilityReasons(evidence, fresh, now, parseTimestamp);
    return {
      evidenceId: evidence.id, sourceId: evidence.source.id, digest: evidence.source.digest,
      observedAt: evidence.source.observedAt, publishedAt: evidence.source.publishedAt,
      receivedAt: evidence.source.receivedAt, scheduledAt: evidence.event?.scheduledAt ?? null,
      ageMs, fresh, usable: usabilityReasons.length === 0,
      quality: evidence.source.quality, rights: evidence.source.rights, verification: evidence.review.verification,
      observation, usabilityReasons,
    };
  });

  const agentNames = new Set<string>();
  const staleAgents: ExistingMidasAgent[] = [];
  for (const snapshot of input.agentSnapshots) {
    assertExactKeys(snapshot, ['agent', 'capturedAt', 'availability', 'confidenceKind', 'evidenceIds', 'explanation'], `agent.${String(snapshot.agent)}`);
    if (!EXISTING_AGENT_SET.has(snapshot.agent)) throw new Error(`invalid_agent_snapshot:agent:${String(snapshot.agent)}`);
    if (!['available', 'unavailable', 'unknown'].includes(snapshot.availability)
      || snapshot.confidenceKind !== 'heuristic_uncalibrated') throw new Error(`invalid_agent_snapshot:contract:${snapshot.agent}`);
    if (agentNames.has(snapshot.agent)) throw new Error('invalid_agent_snapshot:duplicate_agent');
    agentNames.add(snapshot.agent);
    const capturedAt = parseTimestamp(snapshot.capturedAt, `agent.${snapshot.agent}.capturedAt`);
    if (capturedAt > now + input.policy.maxFutureSkewMs) throw new Error(`future_agent_snapshot:${snapshot.agent}`);
    if (now - capturedAt > maxAgentSnapshotAgeMs) staleAgents.push(snapshot.agent);
    for (const evidenceId of snapshot.evidenceIds) {
      if (!evidenceIds.has(evidenceId)) throw new Error(`invalid_agent_snapshot:evidence:${evidenceId}`);
    }
  }
  const present = EXISTING_MIDAS_AGENTS.filter((agent) => agentNames.has(agent));
  const missing = EXISTING_MIDAS_AGENTS.filter((agent) => !agentNames.has(agent));

  const domains: DomainAssessment[] = WORLD_DOMAINS.map((domain) => {
    const domainEvidence = included.filter((evidence) => evidence.domain === domain);
    const rows = sourceRows.filter((row) => domainEvidence.some((evidence) => evidence.id === row.evidenceId));
    const usableRows = rows.filter((row) => row.usable);
    const distinctSourceCount = new Set(usableRows.map((row) => row.sourceId)).size;
    const reasons: string[] = [];
    if (domainEvidence.length === 0) reasons.push('no_evidence');
    if (domainEvidence.length > 0 && rows.every((row) => !row.fresh)) reasons.push('no_fresh_evidence');
    if (distinctSourceCount < input.policy.minimumDistinctSources) reasons.push('insufficient_fresh_source_diversity');
    if (rows.some((row) => row.rights !== 'verified')) reasons.push('rights_not_verified');
    if (rows.some((row) => row.verification !== 'SATYA_PRAMANA_verified')) reasons.push('verification_pending');
    if (rows.some((row) => row.quality < 0.5)) reasons.push('low_quality_evidence');
    if (rows.some((row) => row.usabilityReasons.some((reason) => [
      'synthetic', 'not_yet_effective', 'expired', 'missing_fields',
    ].includes(reason)))) reasons.push('source_constraints_not_satisfied');
    return {
      domain, state: domainEvidence.length === 0 ? 'missing' : reasons.length === 0 ? 'reliable' : 'degraded',
      evidenceCount: domainEvidence.length, freshEvidenceCount: rows.filter((row) => row.fresh).length,
      usableEvidenceCount: usableRows.length, distinctSourceCount,
      totalDistinctSourceCount: new Set(rows.map((row) => row.sourceId)).size, reasons,
    };
  });

  const relationships = input.relationships.map((relationship) => {
    assertExactKeys(relationship, ['id', 'eventEvidenceId', 'asset', 'relation', 'rationale', 'supportingEvidenceIds', 'causal', 'executable'], `relationship.${relationship.id || 'unknown'}`);
    if (!relationship.id || !relationship.asset || !relationship.rationale) throw new Error('invalid_relationship:required_field');
    if (!['positive', 'negative', 'mixed', 'unknown'].includes(relationship.relation)) {
      throw new Error(`invalid_relationship:relation:${relationship.id}`);
    }
    if (!evidenceIds.has(relationship.eventEvidenceId) || relationship.supportingEvidenceIds.some((id) => !evidenceIds.has(id))) {
      throw new Error(`invalid_relationship:evidence:${relationship.id}`);
    }
    if (included.find((evidence) => evidence.id === relationship.eventEvidenceId)?.domain !== 'osiris_events') {
      throw new Error(`invalid_relationship:event_domain:${relationship.id}`);
    }
    if (relationship.causal !== false || relationship.executable !== false) throw new Error(`invalid_relationship:authority:${relationship.id}`);
    return projectRelationship(relationship);
  }).sort((a, b) => a.id.localeCompare(b.id));

  const contradictions = detectWorldContradictions(included);
  const utility = assessWorldSignalUtility(input.utilitySamples, input.policy.minimumUtilitySamples, now, input.policy.maxFutureSkewMs);
  const missingDomains = domains.filter((domain) => domain.state === 'missing').length;
  const degradedDomains = domains.filter((domain) => domain.state === 'degraded').length;
  const unavailableAgents = input.agentSnapshots.filter((snapshot) => snapshot.availability !== 'available').length;
  const status = missingDomains > 0 || missing.length > 0 ? 'insufficient_data'
    : degradedDomains > 0 || unavailableAgents > 0 || staleAgents.length > 0 || contradictions.length > 0
      || duplicateEvidenceIds.length > 0 || utility.state === 'insufficient' ? 'degraded' : 'complete';
  const riskEvents = included.filter((evidence) => evidence.event);
  const score = Math.round(100 * Math.max(0, ...riskEvents.map((evidence) => evidence.event?.riskSeverity ?? 0)));
  const blockingEvidenceIds = riskEvents.filter((evidence) => evidence.event?.blocking).map((evidence) => evidence.id).sort();
  const riskReasons = [...new Set(riskEvents.filter((evidence) => (evidence.event?.riskSeverity ?? 0) > 0)
    .map((evidence) => evidence.event?.basis ?? ''))].sort();
  const riskLevel = score >= 90 ? 'critical' : score >= 67 ? 'high' : score >= 34 ? 'medium' : 'low';
  const decisionReasons = blockingEvidenceIds.length > 0 ? ['blocking_event']
    : status !== 'complete' ? ['intelligence_not_complete'] : ['human_review_required'];
  const caveats = [
    'Les relations evenement-actif sont des hypotheses non causales et non executables.',
    'Les sorties des six agents existants restent heuristiques et non calibrees.',
  ];
  if (contradictions.length > 0) caveats.push(`${contradictions.length} contradiction(s) conservee(s), sans arbitrage automatique.`);
  if (duplicateEvidenceIds.length > 0) caveats.push(`${duplicateEvidenceIds.length} doublon(s) semantique(s) exclu(s).`);
  if (staleAgents.length > 0) caveats.push(`${staleAgents.length} snapshot(s) agent perime(s).`);
  if (utility.state === 'insufficient') caveats.push(utility.explanation);

  return deepFreeze({
    contract: 'midas.world-intelligence/1', generatedAt: input.policy.now, status,
    authority: {
      mode: 'analysis_only', orderAuthority: 'none', executable: false,
      osirisRole: 'observation_only', iaoRole: 'orchestration_only',
      akashaRole: 'provenance_enrichment_only', smaranaRole: 'durable_history_port_only',
      kartaRole: 'human_review_proposal_only', satyaPramanaRole: 'evidence_verification_only',
    },
    domains, contradictions, relationships,
    sources: sourceRows.sort((a, b) => a.evidenceId.localeCompare(b.evidenceId)),
    agents: { expected: [...EXISTING_MIDAS_AGENTS], present, missing, stale: [...staleAgents].sort() },
    deduplication: { receivedCount: input.evidence.length, includedCount: included.length, duplicateEvidenceIds: duplicateEvidenceIds.sort() },
    risk: { score, level: riskLevel, blockingEvidenceIds, reasons: riskReasons },
    decision: {
      action: blockingEvidenceIds.length > 0 || status !== 'complete' ? 'HOLD' : 'REVIEW',
      orderIntentCount: 0, executable: false, reasons: decisionReasons,
    },
    utility,
    explanation: {
      summary: `${included.length} preuve(s), ${WORLD_DOMAINS.length - missingDomains}/${WORLD_DOMAINS.length} domaine(s) couvert(s), ${present.length}/6 agent(s) present(s).`,
      evidenceIds: [...evidenceIds].sort(), caveats,
    },
  });
}

export type { EvidencePolarity };
export { adaptOsirisObservation } from './osiris-boundary.ts';
export { adaptOsirisHistoryForMidas } from './osiris-history-boundary.ts';
export { detectWorldContradictions } from './world-contradictions.ts';
