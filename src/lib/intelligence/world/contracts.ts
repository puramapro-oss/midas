export const WORLD_DOMAINS = [
  'macro',
  'central_banks',
  'inflation',
  'rates',
  'employment',
  'liquidity',
  'volatility',
  'cross_market',
  'energy',
  'commodities',
  'transport',
  'supply_chain',
  'geopolitics',
  'onchain',
  'sentiment',
  'economic_calendar',
  'osiris_events',
  'event_asset_relations',
] as const;

export type WorldDomain = (typeof WORLD_DOMAINS)[number];
export type EvidencePolarity = 'positive' | 'negative' | 'neutral' | 'mixed' | 'unknown';

export const EXISTING_MIDAS_AGENTS = [
  'technical',
  'sentiment',
  'onchain',
  'calendar',
  'pattern',
  'risk',
] as const;

export type ExistingMidasAgent = (typeof EXISTING_MIDAS_AGENTS)[number];

export interface WorldEventContext {
  readonly scheduledAt: string | null;
  readonly status: 'scheduled' | 'observed';
  readonly category: 'macroeconomic' | 'economic_calendar' | 'volatility' | 'osiris';
  readonly riskSeverity: number;
  readonly blocking: boolean;
  readonly basis: string;
}

export interface ReviewedWorldEvidence {
  readonly id: string;
  readonly domain: WorldDomain;
  readonly subject: string;
  readonly metric: string;
  readonly window: string;
  readonly polarity: EvidencePolarity;
  readonly summary: string;
  readonly source: {
    readonly id: string;
    readonly system: 'OSIRIS' | 'AKASHA' | 'public_source' | 'authorized_onchain';
    readonly digest: string;
    readonly publishedAt: string | null;
    readonly observedAt: string;
    readonly receivedAt: string;
    readonly rights: 'verified' | 'restricted' | 'unknown';
    readonly quality: number;
    readonly observation?: OsirisObservationMetadata;
  };
  readonly review: {
    readonly status: 'review_only';
    readonly authority: 'none';
    readonly verification: 'SATYA_PRAMANA_verified' | 'pending';
  };
  readonly event?: WorldEventContext;
}

export interface OsirisObservationMetadata {
  readonly effectiveAt: string | null;
  readonly expiresAt: string | null;
  readonly modifiedAt: string | null;
  readonly version: string | null;
  readonly sourceUrl: string;
  readonly recordUrl: string | null;
  readonly license: string;
  readonly recordLicense: string | null;
  readonly redistribution: 'permitted' | 'permitted_with_attribution' | 'record_license_required';
  readonly confidenceBasis: 'local_heuristic_uncalibrated' | 'uncalibrated';
  readonly missingFields: readonly string[];
  readonly synthetic: boolean;
}

export interface ExistingAgentSnapshot {
  readonly agent: ExistingMidasAgent;
  readonly capturedAt: string;
  readonly availability: 'available' | 'unavailable' | 'unknown';
  readonly confidenceKind: 'heuristic_uncalibrated';
  readonly evidenceIds: readonly string[];
  readonly explanation: string;
}

export interface EventAssetHypothesis {
  readonly id: string;
  readonly eventEvidenceId: string;
  readonly asset: string;
  readonly relation: 'positive' | 'negative' | 'mixed' | 'unknown';
  readonly rationale: string;
  readonly supportingEvidenceIds: readonly string[];
  readonly causal: false;
  readonly executable: false;
}

export interface SignalUtilitySample {
  readonly id: string;
  readonly emittedAt: string;
  readonly evaluatedAt: string;
  readonly expected: Exclude<EvidencePolarity, 'mixed' | 'unknown'>;
  readonly observed: Exclude<EvidencePolarity, 'mixed' | 'unknown'>;
}

export interface WorldIntelligencePolicy {
  readonly now: string;
  readonly maxEvidence: number;
  readonly maxFutureSkewMs: number;
  readonly minimumDistinctSources: number;
  readonly minimumUtilitySamples: number;
  readonly maxAgentSnapshotAgeMs?: number;
  readonly maxAgeMsByDomain: Readonly<Record<WorldDomain, number>>;
}

export interface WorldIntelligenceInput {
  readonly evidence: readonly ReviewedWorldEvidence[];
  readonly agentSnapshots: readonly ExistingAgentSnapshot[];
  readonly relationships: readonly EventAssetHypothesis[];
  readonly utilitySamples: readonly SignalUtilitySample[];
  readonly policy: WorldIntelligencePolicy;
}

export interface WorldContradiction {
  readonly key: string;
  readonly evidenceIds: readonly [string, string];
  readonly reason: 'opposite_polarity_same_subject_metric_window';
}

export interface DomainAssessment {
  readonly domain: WorldDomain;
  readonly state: 'reliable' | 'degraded' | 'missing';
  readonly evidenceCount: number;
  readonly freshEvidenceCount: number;
  readonly usableEvidenceCount: number;
  readonly distinctSourceCount: number;
  readonly totalDistinctSourceCount: number;
  readonly reasons: readonly string[];
}

export interface OsirisObservationInput {
  readonly id: string;
  readonly family: 'natural_hazard' | 'weather_alert' | 'public_data_catalog';
  readonly kind: string;
  readonly title: string;
  readonly summary: string | null;
  readonly coordinates: { readonly longitude: number; readonly latitude: number } | null;
  readonly observed_at: string;
  readonly published_at: string | null;
  readonly effective_at: string | null;
  readonly expires_at: string | null;
  readonly modified_at: string | null;
  readonly received_at: string;
  readonly version: string | null;
  readonly provenance: {
    readonly source_id: string;
    readonly source_url: string;
    readonly record_url: string | null;
    readonly license: string;
    readonly record_license: string | null;
    readonly redistribution: 'permitted' | 'permitted_with_attribution' | 'record_license_required';
  };
  readonly confidence: {
    readonly value: number;
    readonly basis: 'local_heuristic_uncalibrated' | 'uncalibrated';
  };
  readonly missing_fields: readonly string[];
  readonly synthetic: boolean;
}

export interface OsirisToMidasOptions {
  readonly digest: string;
  readonly rights: ReviewedWorldEvidence['source']['rights'];
  readonly verification: ReviewedWorldEvidence['review']['verification'];
  readonly eventStatus: WorldEventContext['status'];
  readonly scheduledAt: string | null;
  readonly riskSeverity: number;
  readonly blocking: boolean;
  readonly riskBasis: string;
}

export interface SignalUtilityAssessment {
  readonly state: 'sufficient' | 'insufficient';
  readonly sampleCount: number;
  readonly directionalHitRate: number | null;
  readonly abstentionRate: number;
  readonly explanation: string;
}

export interface WorldIntelligenceReport {
  readonly contract: 'midas.world-intelligence/1';
  readonly generatedAt: string;
  readonly status: 'complete' | 'degraded' | 'insufficient_data';
  readonly authority: {
    readonly mode: 'analysis_only';
    readonly orderAuthority: 'none';
    readonly executable: false;
    readonly osirisRole: 'observation_only';
    readonly iaoRole: 'orchestration_only';
    readonly akashaRole: 'provenance_enrichment_only';
    readonly smaranaRole: 'durable_history_port_only';
    readonly kartaRole: 'human_review_proposal_only';
    readonly satyaPramanaRole: 'evidence_verification_only';
  };
  readonly domains: readonly DomainAssessment[];
  readonly contradictions: readonly WorldContradiction[];
  readonly relationships: readonly EventAssetHypothesis[];
  readonly sources: readonly {
    readonly evidenceId: string;
    readonly sourceId: string;
    readonly digest: string;
    readonly observedAt: string;
    readonly publishedAt: string | null;
    readonly receivedAt: string;
    readonly scheduledAt: string | null;
    readonly ageMs: number;
    readonly fresh: boolean;
    readonly usable: boolean;
    readonly quality: number;
    readonly rights: ReviewedWorldEvidence['source']['rights'];
    readonly verification: ReviewedWorldEvidence['review']['verification'];
    readonly observation: ReviewedWorldEvidence['source']['observation'];
    readonly usabilityReasons: readonly string[];
  }[];
  readonly agents: {
    readonly expected: readonly ExistingMidasAgent[];
    readonly present: readonly ExistingMidasAgent[];
    readonly missing: readonly ExistingMidasAgent[];
    readonly stale: readonly ExistingMidasAgent[];
  };
  readonly deduplication: {
    readonly receivedCount: number;
    readonly includedCount: number;
    readonly duplicateEvidenceIds: readonly string[];
  };
  readonly risk: {
    readonly score: number;
    readonly level: 'low' | 'medium' | 'high' | 'critical';
    readonly blockingEvidenceIds: readonly string[];
    readonly reasons: readonly string[];
  };
  readonly decision: {
    readonly action: 'HOLD' | 'REVIEW';
    readonly orderIntentCount: 0;
    readonly executable: false;
    readonly reasons: readonly string[];
  };
  readonly utility: SignalUtilityAssessment;
  readonly explanation: {
    readonly summary: string;
    readonly evidenceIds: readonly string[];
    readonly caveats: readonly string[];
  };
}
