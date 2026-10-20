import type {
  OsirisObservationInput,
  OsirisToMidasOptions,
  ReviewedWorldEvidence,
} from './contracts.ts';

function assertUnitInterval(value: number, field: string): void {
  if (!Number.isFinite(value) || value < 0 || value > 1) throw new Error(`invalid_unit_interval:${field}`);
}

export function adaptOsirisObservation(
  observation: OsirisObservationInput,
  options: OsirisToMidasOptions,
): ReviewedWorldEvidence {
  if (!['verified', 'restricted', 'unknown'].includes(options.rights)
    || !['SATYA_PRAMANA_verified', 'pending'].includes(options.verification)
    || !['scheduled', 'observed'].includes(options.eventStatus)) {
    throw new Error('invalid_osiris_options:contract');
  }
  if (typeof options.blocking !== 'boolean') throw new Error('invalid_osiris_options:blocking');
  assertUnitInterval(observation.confidence.value, `osiris.${observation.id}.confidence`);
  assertUnitInterval(options.riskSeverity, `osiris.${observation.id}.riskSeverity`);
  if (!observation.id || !observation.kind || !observation.title || !options.digest || !options.riskBasis) {
    throw new Error('invalid_osiris_observation:required_field');
  }
  if (!['permitted', 'permitted_with_attribution', 'record_license_required'].includes(observation.provenance.redistribution)
    || !['local_heuristic_uncalibrated', 'uncalibrated'].includes(observation.confidence.basis)
    || typeof observation.synthetic !== 'boolean'
    || !Array.isArray(observation.missing_fields)) {
    throw new Error('invalid_osiris_observation:contract');
  }
  if (observation.provenance.redistribution === 'record_license_required'
    && observation.provenance.record_license === null && options.rights === 'verified') {
    throw new Error('invalid_osiris_observation:rights_unverified');
  }
  return {
    id: `osiris:${observation.provenance.source_id}:${observation.id}`,
    domain: 'osiris_events', subject: observation.id, metric: observation.kind,
    window: options.scheduledAt ?? observation.observed_at, polarity: 'unknown',
    summary: observation.summary ?? observation.title,
    source: {
      id: `osiris:${observation.provenance.source_id}`, system: 'OSIRIS', digest: options.digest,
      publishedAt: observation.published_at, observedAt: observation.observed_at,
      receivedAt: observation.received_at, rights: options.rights, quality: observation.confidence.value,
      observation: {
        effectiveAt: observation.effective_at,
        expiresAt: observation.expires_at,
        modifiedAt: observation.modified_at,
        version: observation.version,
        sourceUrl: observation.provenance.source_url,
        recordUrl: observation.provenance.record_url,
        license: observation.provenance.license,
        recordLicense: observation.provenance.record_license,
        redistribution: observation.provenance.redistribution,
        confidenceBasis: observation.confidence.basis,
        missingFields: [...observation.missing_fields],
        synthetic: observation.synthetic,
      },
    },
    review: { status: 'review_only', authority: 'none', verification: options.verification },
    event: {
      scheduledAt: options.scheduledAt, status: options.eventStatus, category: 'osiris',
      riskSeverity: options.riskSeverity, blocking: options.blocking, basis: options.riskBasis,
    },
  };
}
