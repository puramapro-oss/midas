import type { ReviewedWorldEvidence } from './contracts.ts';

type TimestampParser = (value: string, field: string) => number;

function assertExactKeys(value: object, allowed: readonly string[], field: string): void {
  const allowedSet = new Set(allowed);
  const unknown = Object.keys(value).find((key) => !allowedSet.has(key));
  if (unknown) throw new Error(`invalid_contract:${field}.${unknown}`);
}

export function validateOsirisObservation(
  evidence: ReviewedWorldEvidence,
  parseTimestamp: TimestampParser,
): void {
  const observation = evidence.source.observation;
  if (!observation) return;
  assertExactKeys(observation, [
    'effectiveAt', 'expiresAt', 'modifiedAt', 'version', 'sourceUrl', 'recordUrl', 'license',
    'recordLicense', 'redistribution', 'confidenceBasis', 'missingFields', 'synthetic',
  ], `evidence.${evidence.id}.source.observation`);
  if (!observation.sourceUrl || !observation.license
    || !['permitted', 'permitted_with_attribution', 'record_license_required'].includes(observation.redistribution)
    || !['local_heuristic_uncalibrated', 'uncalibrated'].includes(observation.confidenceBasis)
    || typeof observation.synthetic !== 'boolean'
    || !Array.isArray(observation.missingFields)
    || observation.missingFields.some((field) => typeof field !== 'string' || field.length === 0)) {
    throw new Error(`invalid_evidence:observation_contract:${evidence.id}`);
  }
  for (const [field, value] of [
    ['effectiveAt', observation.effectiveAt],
    ['expiresAt', observation.expiresAt],
    ['modifiedAt', observation.modifiedAt],
  ] as const) {
    if (value !== null) parseTimestamp(value, `evidence.${evidence.id}.observation.${field}`);
  }
  if (observation.redistribution === 'record_license_required'
    && observation.recordLicense === null && evidence.source.rights === 'verified') {
    throw new Error(`invalid_evidence:observation_rights:${evidence.id}`);
  }
}

export function observationUsabilityReasons(
  evidence: ReviewedWorldEvidence,
  fresh: boolean,
  now: number,
  parseTimestamp: TimestampParser,
): string[] {
  const reasons: string[] = [];
  const observation = evidence.source.observation;
  if (!fresh) reasons.push('stale');
  if (evidence.source.rights !== 'verified') reasons.push('rights_not_verified');
  if (evidence.review.verification !== 'SATYA_PRAMANA_verified') reasons.push('verification_pending');
  if (evidence.source.quality < 0.5) reasons.push('low_quality');
  if (observation?.synthetic) reasons.push('synthetic');
  if (observation?.modifiedAt) {
    const modifiedAt = parseTimestamp(observation.modifiedAt, `evidence.${evidence.id}.observation.modifiedAt`);
    const receivedAt = parseTimestamp(evidence.source.receivedAt, `evidence.${evidence.id}.receivedAt`);
    if (modifiedAt > receivedAt) reasons.push('modification_after_reception');
    if (modifiedAt > now) reasons.push('future_modification');
  }
  if (observation?.effectiveAt && parseTimestamp(
    observation.effectiveAt, `evidence.${evidence.id}.observation.effectiveAt`,
  ) > now) reasons.push('not_yet_effective');
  if (observation?.expiresAt && parseTimestamp(
    observation.expiresAt, `evidence.${evidence.id}.observation.expiresAt`,
  ) <= now) reasons.push('expired');
  if ((observation?.missingFields.length ?? 0) > 0) reasons.push('missing_fields');
  return reasons;
}
