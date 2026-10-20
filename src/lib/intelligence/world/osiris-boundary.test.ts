import assert from 'node:assert/strict';
import test from 'node:test';
import { WORLD_DOMAINS, type OsirisObservationInput, type WorldIntelligenceInput } from './contracts.ts';
import { adaptOsirisObservation, compileWorldIntelligence } from './world-intelligence.ts';

const NOW = '2026-10-20T10:00:00.000Z';

function observation(overrides: Partial<OsirisObservationInput> = {}): OsirisObservationInput {
  return {
    id: 'event-42', family: 'natural_hazard', kind: 'wildfire', title: 'Feu observe', summary: null,
    coordinates: { longitude: 2.3, latitude: 48.8 }, observed_at: '2026-10-20T08:00:00Z',
    published_at: '2026-10-20T08:01:00Z', effective_at: '2026-10-20T08:00:00Z',
    expires_at: null, modified_at: '2026-10-20T08:01:00Z', received_at: '2026-10-20T08:02:00Z', version: '1',
    provenance: {
      source_id: 'nasa-eonet', source_url: 'https://example.test/source', record_url: 'https://example.test/42',
      license: 'public', record_license: null, redistribution: 'permitted_with_attribution',
    },
    confidence: { value: 0.8, basis: 'local_heuristic_uncalibrated' }, missing_fields: [], synthetic: false,
    ...overrides,
  };
}

const options = {
  digest: 'sha256:event-42', rights: 'verified' as const, verification: 'SATYA_PRAMANA_verified' as const,
  eventStatus: 'observed' as const, scheduledAt: null, riskSeverity: 0.7, blocking: true,
  riskBasis: 'Impact potentiel a revoir.',
};

function reportFor(item: ReturnType<typeof adaptOsirisObservation>) {
  const input: WorldIntelligenceInput = {
    evidence: [item], agentSnapshots: [], relationships: [], utilitySamples: [],
    policy: {
      now: NOW, maxEvidence: 10, maxFutureSkewMs: 0, minimumDistinctSources: 1,
      minimumUtilitySamples: 1,
      maxAgeMsByDomain: Object.fromEntries(WORLD_DOMAINS.map((domain) => [domain, 4 * 60 * 60_000])),
    } as WorldIntelligenceInput['policy'],
  };
  return compileWorldIntelligence(input);
}

test('adapte OSIRIS vers MIDAS en conservant provenance et absence autorite', () => {
  const input = observation();
  const adapted = adaptOsirisObservation(input, options);
  assert.equal(adapted.source.id, 'osiris:nasa-eonet');
  assert.equal(adapted.review.authority, 'none');
  assert.equal(adapted.event?.blocking, true);
  assert.deepEqual(adapted.source.observation, {
    effectiveAt: input.effective_at, expiresAt: input.expires_at, modifiedAt: input.modified_at,
    version: input.version, sourceUrl: input.provenance.source_url, recordUrl: input.provenance.record_url,
    license: input.provenance.license, recordLicense: input.provenance.record_license,
    redistribution: input.provenance.redistribution, confidenceBasis: input.confidence.basis,
    missingFields: [], synthetic: false,
  });
});

test('OSIRIS synthetique, incomplet ou expire reste inutilisable et impose HOLD', () => {
  for (const input of [
    observation({ id: 'synthetic', synthetic: true }),
    observation({ id: 'missing', missing_fields: ['coordinates'] }),
    observation({ id: 'expired', expires_at: '2026-10-20T09:59:59Z' }),
  ]) {
    const adapted = adaptOsirisObservation(input, { ...options, digest: `sha256:${input.id}`, blocking: false });
    const report = reportFor(adapted);
    assert.equal(report.sources[0].usable, false);
    assert.deepEqual(report.decision, {
      action: 'HOLD', orderIntentCount: 0, executable: false, reasons: ['intelligence_not_complete'],
    });
  }
});

test('refuse les contrats OSIRIS ambigus au lieu de les rendre executables', () => {
  assert.throws(() => adaptOsirisObservation(observation(), {
    ...options, blocking: undefined as unknown as boolean,
  }), /invalid_osiris_options:blocking/);
  assert.throws(() => adaptOsirisObservation(observation({
    provenance: { ...observation().provenance, redistribution: 'record_license_required', record_license: null },
  }), options), /invalid_osiris_observation:rights_unverified/);

  const valid = adaptOsirisObservation(observation(), options);
  const malformed = {
    ...valid,
    event: {
      ...valid.event!,
      blocking: undefined as unknown as boolean,
    },
  };
  assert.throws(() => reportFor(malformed), /invalid_evidence:event_blocking/);
});

test('T1-D6: modification apres reception ou horloge rend le contexte inutilisable', () => {
  for (const modifiedAt of ['2026-10-20T09:00:00Z', '2026-10-22T10:00:00Z']) {
    const adapted = adaptOsirisObservation(observation({ modified_at: modifiedAt }), {
      ...options, blocking: false,
    });
    const report = reportFor(adapted);
    assert.equal(report.sources[0].usable, false);
    assert.ok(report.sources[0].usabilityReasons.includes('modification_after_reception'));
    assert.equal(report.sources[0].usabilityReasons.includes('future_modification'), Date.parse(modifiedAt) > Date.parse(NOW));
    assert.equal(report.decision.action, 'HOLD');
    assert.equal(report.decision.executable, false);
    assert.equal(report.decision.orderIntentCount, 0);
  }
});

test('T1-D6: modification recue valide et evenement futur conservent leurs chronologies distinctes', () => {
  const valid = reportFor(adaptOsirisObservation(observation(), { ...options, blocking: false }));
  assert.equal(valid.sources[0].usable, true);
  const future = reportFor(adaptOsirisObservation(observation({
    effective_at: '2026-10-21T10:00:00Z', expires_at: '2026-10-22T10:00:00Z',
  }), { ...options, blocking: false, eventStatus: 'scheduled' }));
  assert.equal(future.sources[0].usable, false);
  assert.deepEqual(future.sources[0].usabilityReasons, ['not_yet_effective']);
  assert.equal(future.sources[0].observation?.expiresAt, '2026-10-22T10:00:00Z');
});

test('T1-D7: figer le rapport ne fige ni ne partage les metadonnees appelantes', () => {
  const adapted = adaptOsirisObservation(observation(), { ...options, blocking: false });
  const metadata = adapted.source.observation!;
  const report = reportFor(adapted);
  const projected = report.sources[0].observation!;
  assert.equal(Object.isFrozen(metadata), false);
  assert.equal(Object.isFrozen(metadata.missingFields), false);
  assert.notEqual(projected, metadata);
  assert.notEqual(projected.missingFields, metadata.missingFields);
  assert.equal(Object.isFrozen(projected), true);
  assert.equal(Object.isFrozen(projected.missingFields), true);
  assert.equal(Reflect.set(metadata, 'version', 'caller-next-version'), true);
  assert.equal(Reflect.set(metadata.missingFields, '0', 'caller-next-field'), true);
  assert.equal(projected.version, '1');
  assert.deepEqual(projected.missingFields, []);
});
