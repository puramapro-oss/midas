import {
  WORLD_DOMAINS,
  type EvidencePolarity,
  type ReviewedWorldEvidence,
} from './contracts.ts';
import {
  MIDAS_OSIRIS_HISTORY_BRIDGE_CONTRACT,
  OSIRIS_WORLD_HISTORY_CONTRACT,
  type OsirisEvidenceClass,
  type OsirisHistoricalSignalTrace,
  type OsirisHistoricalSignalInput,
  type OsirisHistoricalSourceInput,
  type OsirisHistoryAvailability,
  type OsirisHistoryBridgeResult,
  type OsirisHistoryKind,
  type OsirisHistoryBatchInput,
} from './osiris-history-contracts.ts';

export * from './osiris-history-contracts.ts';

const RFC3339_WITH_ZONE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?(Z|[+-]\d{2}:\d{2})$/;
const SHA256 = /^sha256:[a-f0-9]{64}$/;
const POLARITIES = new Set<EvidencePolarity>(['positive', 'negative', 'neutral', 'mixed', 'unknown']);
const EVIDENCE_CLASSES = new Set<OsirisEvidenceClass>(['fact', 'hypothesis', 'prediction', 'simulation']);
const AVAILABILITIES = new Set<OsirisHistoryAvailability>(['available', 'partial', 'unavailable']);
const REDISTRIBUTION = new Set(['permitted', 'permitted_with_attribution', 'record_license_required']);
const RIGHTS = new Set(['verified', 'restricted', 'unknown']);
const VERIFICATIONS = new Set(['SATYA_PRAMANA_verified', 'pending']);
const SENSITIVITIES = new Set(['public_economic', 'public_aggregate', 'public_event']);
const KIND_BY_CLASS: Readonly<Record<OsirisEvidenceClass, OsirisHistoryKind>> = {
  fact: 'observed_fact',
  hypothesis: 'reconstruction',
  prediction: 'prediction',
  simulation: 'simulation',
};

function assertExactKeys(value: object, allowed: readonly string[], field: string): void {
  const allowedSet = new Set(allowed);
  const unknown = Object.keys(value).find((key) => !allowedSet.has(key));
  if (unknown) throw new Error(`invalid_contract:${field}.${unknown}`);
}

function requiredString(value: unknown, field: string): asserts value is string {
  if (typeof value !== 'string' || value.trim().length === 0) throw new Error(`invalid_required_string:${field}`);
}

function parseZonedTimestamp(value: string, field: string): number {
  const match = RFC3339_WITH_ZONE.exec(value);
  if (!match) throw new Error(`invalid_timestamp_zone:${field}`);
  const [, year, month, day, hour, minute, second, fraction = '', zone] = match;
  const milliseconds = Number(fraction.slice(0, 3).padEnd(3, '0'));
  const offsetMinutes = zone === 'Z'
    ? 0
    : (zone.startsWith('-') ? -1 : 1) * (Number(zone.slice(1, 3)) * 60 + Number(zone.slice(4, 6)));
  if (Math.abs(offsetMinutes) > 14 * 60 || Number(zone.slice(4, 6)) > 59) {
    throw new Error(`invalid_timestamp_zone:${field}`);
  }
  const local = Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute), Number(second), milliseconds);
  const check = new Date(local);
  if (check.getUTCFullYear() !== Number(year) || check.getUTCMonth() !== Number(month) - 1
    || check.getUTCDate() !== Number(day) || check.getUTCHours() !== Number(hour)
    || check.getUTCMinutes() !== Number(minute) || check.getUTCSeconds() !== Number(second)) {
    throw new Error(`invalid_timestamp:${field}`);
  }
  return local - offsetMinutes * 60_000;
}

function asUtc(value: string, field: string): string {
  return new Date(parseZonedTimestamp(value, field)).toISOString();
}

function assertPublicHttpsUrl(value: string, field: string): void {
  let parsed: URL;
  try { parsed = new URL(value); } catch { throw new Error(`invalid_public_url:${field}`); }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) throw new Error(`invalid_public_url:${field}`);
  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const privateIpv4 = /^(?:10\.|127\.|169\.254\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(hostname);
  const privateIpv6 = hostname === '::1' || /^f[cd][0-9a-f]{2}:/.test(hostname) || /^fe[89ab][0-9a-f]:/.test(hostname);
  if (hostname === 'localhost' || hostname.endsWith('.localhost') || hostname.endsWith('.local')
    || hostname.endsWith('.internal') || privateIpv4 || privateIpv6) {
    throw new Error(`private_source_url:${field}`);
  }
}

function deepFreeze<T>(value: T): Readonly<T> {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child);
  }
  return value;
}

function validateSource(source: OsirisHistoricalSourceInput): void {
  assertExactKeys(source, [
    'id', 'sourceUrl', 'recordUrl', 'license', 'recordLicense', 'redistribution', 'rights', 'verification', 'sensitivity',
  ], `source.${source.id || 'unknown'}`);
  requiredString(source.id, 'source.id');
  requiredString(source.license, `source.${source.id}.license`);
  assertPublicHttpsUrl(source.sourceUrl, `source.${source.id}.sourceUrl`);
  if (source.recordUrl !== null) assertPublicHttpsUrl(source.recordUrl, `source.${source.id}.recordUrl`);
  if (source.recordLicense !== null && source.recordLicense.trim().length === 0) {
    throw new Error(`invalid_record_license:${source.id}`);
  }
  if (!REDISTRIBUTION.has(source.redistribution) || !RIGHTS.has(source.rights)
    || !VERIFICATIONS.has(source.verification) || !SENSITIVITIES.has(source.sensitivity)) {
    throw new Error(`invalid_source_contract:${source.id}`);
  }
  if (source.redistribution === 'record_license_required'
    && (source.recordLicense === null || source.recordLicense.trim().length === 0)) {
    throw new Error(`missing_record_license:${source.id}`);
  }
}

function validateSignal(signal: OsirisHistoricalSignalInput, sources: ReadonlyMap<string, OsirisHistoricalSourceInput>): void {
  assertExactKeys(signal, ['record', 'digest', 'availableAt', 'freshUntil', 'kind', 'projection'], 'signal');
  assertExactKeys(signal.record, [
    'id', 'seriesId', 'subjectId', 'metric', 'value', 'unit', 'validTime', 'publishedAt', 'observedAt',
    'evidenceClass', 'availability', 'revision', 'supersedes', 'sourceRefs', 'assumptions', 'geometry', 'metadata',
  ], `record.${signal.record.id || 'unknown'}`);
  assertExactKeys(signal.projection, ['domain', 'polarity', 'summary', 'quality'], `record.${signal.record.id}.projection`);
  const record = signal.record;
  for (const [field, value] of [
    ['id', record.id], ['seriesId', record.seriesId], ['subjectId', record.subjectId], ['metric', record.metric],
    ['projection.summary', signal.projection.summary],
  ] as const) requiredString(value, `record.${field}`);
  if (!SHA256.test(signal.digest)) throw new Error(`invalid_digest:${record.id}`);
  if (!EVIDENCE_CLASSES.has(record.evidenceClass) || !AVAILABILITIES.has(record.availability)
    || KIND_BY_CLASS[record.evidenceClass] !== signal.kind) throw new Error(`invalid_evidence_class:${record.id}`);
  if (!WORLD_DOMAINS.includes(signal.projection.domain) || !POLARITIES.has(signal.projection.polarity)) {
    throw new Error(`invalid_projection:${record.id}`);
  }
  if (!Number.isFinite(signal.projection.quality) || signal.projection.quality < 0 || signal.projection.quality > 1) {
    throw new Error(`invalid_quality:${record.id}`);
  }
  if (!Number.isInteger(record.revision) || record.revision < 1) throw new Error(`invalid_revision:${record.id}`);
  if ((record.revision === 1 && record.supersedes !== null)
    || (record.revision > 1 && (record.supersedes === null || record.supersedes.length === 0))) {
    throw new Error(`invalid_supersedes:${record.id}`);
  }
  if (!Array.isArray(record.sourceRefs) || !Array.isArray(record.assumptions)
    || record.sourceRefs.some((ref) => typeof ref !== 'string' || ref.length === 0)
    || record.assumptions.some((assumption) => typeof assumption !== 'string' || assumption.length === 0)) {
    throw new Error(`invalid_lineage:${record.id}`);
  }
  if (record.sourceRefs.length === 0) throw new Error(`missing_sources:${record.id}`);
  if (record.evidenceClass !== 'fact' && record.assumptions.length === 0) throw new Error(`missing_assumptions:${record.id}`);
  if (!(record.value === null || typeof record.value === 'string' || typeof record.value === 'boolean'
    || (typeof record.value === 'number' && Number.isFinite(record.value)))) {
    throw new Error(`invalid_value:${record.id}`);
  }
  if (record.unit !== null && (typeof record.unit !== 'string' || record.unit.trim().length === 0)) {
    throw new Error(`invalid_unit:${record.id}`);
  }
  if (record.geometry !== null && (typeof record.geometry !== 'object' || Array.isArray(record.geometry))) {
    throw new Error(`invalid_geometry:${record.id}`);
  }
  if (typeof record.metadata !== 'object' || record.metadata === null || Array.isArray(record.metadata)) {
    throw new Error(`invalid_metadata:${record.id}`);
  }
  if (new Set(record.sourceRefs).size !== record.sourceRefs.length) throw new Error(`duplicate_source_ref:${record.id}`);
  for (const ref of record.sourceRefs) if (!sources.has(ref)) throw new Error(`unknown_source_ref:${record.id}:${ref}`);
  const validTime = parseZonedTimestamp(record.validTime, `record.${record.id}.validTime`);
  const publishedAt = parseZonedTimestamp(record.publishedAt, `record.${record.id}.publishedAt`);
  const observedAt = parseZonedTimestamp(record.observedAt, `record.${record.id}.observedAt`);
  const availableAt = parseZonedTimestamp(signal.availableAt, `record.${record.id}.availableAt`);
  if (record.evidenceClass === 'fact' && observedAt < validTime) throw new Error(`invalid_time_order:${record.id}:observed_before_valid`);
  if (publishedAt < observedAt || availableAt < publishedAt) throw new Error(`invalid_time_order:${record.id}:availability`);
  if (signal.freshUntil !== null
    && parseZonedTimestamp(signal.freshUntil, `record.${record.id}.freshUntil`) < observedAt) {
    throw new Error(`invalid_time_order:${record.id}:freshness`);
  }
}

function aggregateRights(sources: readonly OsirisHistoricalSourceInput[]): ReviewedWorldEvidence['source']['rights'] {
  if (sources.every((source) => source.rights === 'verified')) return 'verified';
  return sources.some((source) => source.rights === 'unknown') ? 'unknown' : 'restricted';
}

function aggregateVerification(sources: readonly OsirisHistoricalSourceInput[]): ReviewedWorldEvidence['review']['verification'] {
  return sources.every((source) => source.verification === 'SATYA_PRAMANA_verified')
    ? 'SATYA_PRAMANA_verified' : 'pending';
}

export function adaptOsirisHistoryForMidas(input: OsirisHistoryBatchInput): OsirisHistoryBridgeResult {
  assertExactKeys(input, ['contract', 'asOf', 'sources', 'signals'], 'historyBatch');
  if (input.contract !== OSIRIS_WORLD_HISTORY_CONTRACT) throw new Error('invalid_history_contract_version');
  if (!Array.isArray(input.sources) || !Array.isArray(input.signals)) throw new Error('invalid_history_collections');
  const asOf = parseZonedTimestamp(input.asOf, 'historyBatch.asOf');
  const sourceMap = new Map<string, OsirisHistoricalSourceInput>();
  for (const source of input.sources) {
    validateSource(source);
    if (sourceMap.has(source.id)) throw new Error(`duplicate_source:${source.id}`);
    sourceMap.set(source.id, source);
  }

  const uniqueSignals = new Map<string, OsirisHistoricalSignalInput>();
  const duplicateRecordIds: string[] = [];
  for (const signal of input.signals) {
    validateSignal(signal, sourceMap);
    const prior = uniqueSignals.get(signal.record.id);
    if (!prior) uniqueSignals.set(signal.record.id, signal);
    else if (JSON.stringify(prior) === JSON.stringify(signal)) duplicateRecordIds.push(signal.record.id);
    else throw new Error(`conflicting_duplicate_record:${signal.record.id}`);
  }

  for (const signal of uniqueSignals.values()) {
    const { record } = signal;
    if (record.supersedes === null) continue;
    const prior = uniqueSignals.get(record.supersedes);
    if (!prior || prior.record.seriesId !== record.seriesId || prior.record.validTime !== record.validTime
      || prior.record.revision >= record.revision) throw new Error(`invalid_revision_chain:${record.id}`);
  }

  const exclusions: OsirisHistoryBridgeResult['exclusions'][number][] = [];
  const eligible: OsirisHistoricalSignalInput[] = [];
  for (const signal of uniqueSignals.values()) {
    const { record } = signal;
    if (parseZonedTimestamp(record.validTime, `record.${record.id}.validTime`) > asOf) {
      exclusions.push({ recordId: record.id, reason: 'valid_after_cutoff' });
    } else if (parseZonedTimestamp(record.publishedAt, `record.${record.id}.publishedAt`) > asOf) {
      exclusions.push({ recordId: record.id, reason: 'published_after_cutoff' });
    } else if (parseZonedTimestamp(signal.availableAt, `record.${record.id}.availableAt`) > asOf) {
      exclusions.push({ recordId: record.id, reason: 'available_after_cutoff' });
    } else eligible.push(signal);
  }

  const selected = new Map<string, OsirisHistoricalSignalInput>();
  for (const signal of eligible.sort((left, right) => left.record.id.localeCompare(right.record.id))) {
    const logicalKey = `${signal.record.seriesId}\u0000${asUtc(signal.record.validTime, `record.${signal.record.id}.validTime`)}`;
    const prior = selected.get(logicalKey);
    if (!prior || signal.record.revision > prior.record.revision) {
      if (prior) exclusions.push({ recordId: prior.record.id, reason: 'superseded_revision' });
      selected.set(logicalKey, signal);
    } else exclusions.push({ recordId: signal.record.id, reason: 'superseded_revision' });
  }
  const evidence: ReviewedWorldEvidence[] = [];
  const traces: OsirisHistoricalSignalTrace[] = [];
  const decisionReasons = new Set<string>();
  for (const signal of [...selected.values()].sort((left, right) => left.record.id.localeCompare(right.record.id))) {
    const { record } = signal;
    const sources = record.sourceRefs.map((ref) => sourceMap.get(ref)!);
    const primary = sources[0];
    const missingFields: string[] = [];
    if (record.availability !== 'available') missingFields.push(`availability:${record.availability}`);
    if (record.evidenceClass !== 'fact') missingFields.push(`evidence_class:${record.evidenceClass}`);
    if (signal.freshUntil === null) missingFields.push('fresh_until');
    const freshUntilMs = signal.freshUntil === null ? null
      : parseZonedTimestamp(signal.freshUntil, `record.${record.id}.freshUntil`);
    if (freshUntilMs === null) decisionReasons.add('freshness_not_declared');
    if (freshUntilMs !== null && freshUntilMs <= asOf) decisionReasons.add('stale_history');
    if (record.availability !== 'available') decisionReasons.add('historical_gap');
    if (record.evidenceClass !== 'fact') decisionReasons.add('non_observed_evidence');
    if (aggregateRights(sources) !== 'verified') decisionReasons.add('rights_not_verified');
    if (aggregateVerification(sources) !== 'SATYA_PRAMANA_verified') decisionReasons.add('verification_pending');
    const evidenceId = `osiris-history:${record.id}:r${record.revision}`;
    const sourceRefs = [...record.sourceRefs].sort();
    evidence.push({
      id: evidenceId,
      domain: signal.projection.domain,
      subject: record.subjectId,
      metric: record.metric,
      window: asUtc(record.validTime, `record.${record.id}.validTime`),
      polarity: signal.projection.polarity,
      summary: signal.projection.summary,
      source: {
        id: `osiris-history:${sourceRefs.join('+')}`,
        system: 'OSIRIS',
        digest: signal.digest,
        publishedAt: asUtc(record.publishedAt, `record.${record.id}.publishedAt`),
        observedAt: asUtc(record.observedAt, `record.${record.id}.observedAt`),
        receivedAt: asUtc(signal.availableAt, `record.${record.id}.availableAt`),
        rights: aggregateRights(sources),
        quality: signal.projection.quality,
        observation: {
          effectiveAt: asUtc(record.validTime, `record.${record.id}.validTime`),
          expiresAt: signal.freshUntil === null ? null : asUtc(signal.freshUntil, `record.${record.id}.freshUntil`),
          modifiedAt: asUtc(record.publishedAt, `record.${record.id}.publishedAt`),
          version: `${OSIRIS_WORLD_HISTORY_CONTRACT}:${record.id}:r${record.revision}`,
          sourceUrl: primary.sourceUrl,
          recordUrl: primary.recordUrl,
          license: primary.license,
          recordLicense: primary.recordLicense,
          redistribution: primary.redistribution,
          confidenceBasis: 'uncalibrated',
          missingFields,
          synthetic: record.evidenceClass !== 'fact',
        },
      },
      review: {
        status: 'review_only', authority: 'none', verification: aggregateVerification(sources),
      },
    });
    traces.push({
      evidenceId, recordId: record.id, seriesId: record.seriesId,
      signalVersion: `${OSIRIS_WORLD_HISTORY_CONTRACT}:${record.id}:r${record.revision}:${signal.digest}`,
      digest: signal.digest, kind: signal.kind, evidenceClass: record.evidenceClass,
      availability: record.availability, revision: record.revision, supersedes: record.supersedes,
      validTime: record.validTime, publishedAt: record.publishedAt, observedAt: record.observedAt,
      availableAt: signal.availableAt, freshUntil: signal.freshUntil,
      sourceRefs, sources: sourceRefs.map((ref) => sourceMap.get(ref)!), assumptions: [...record.assumptions],
    });
  }
  if (evidence.length === 0) decisionReasons.add('no_history_available_at_cutoff');
  const reasons = [...decisionReasons].sort();
  return deepFreeze({
    contract: MIDAS_OSIRIS_HISTORY_BRIDGE_CONTRACT,
    upstreamContract: OSIRIS_WORLD_HISTORY_CONTRACT,
    asOf: new Date(asOf).toISOString(), evidence, traces,
    exclusions: exclusions.sort((left, right) => left.recordId.localeCompare(right.recordId)),
    deduplication: {
      receivedCount: input.signals.length, uniqueCount: uniqueSignals.size,
      duplicateRecordIds: duplicateRecordIds.sort(),
    },
    decision: { action: reasons.length > 0 ? 'HOLD' : 'REVIEW', orderIntentCount: 0, executable: false, reasons },
  });
}
