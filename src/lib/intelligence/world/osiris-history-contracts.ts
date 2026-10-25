import type { EvidencePolarity, ReviewedWorldEvidence, WorldDomain } from './contracts.ts';

export const OSIRIS_WORLD_HISTORY_CONTRACT = 'osiris.world-history/1' as const;
export const MIDAS_OSIRIS_HISTORY_BRIDGE_CONTRACT = 'midas.osiris-history-bridge/1' as const;

export type OsirisEvidenceClass = 'fact' | 'hypothesis' | 'prediction' | 'simulation';
export type OsirisHistoryKind = 'observed_fact' | 'reconstruction' | 'prediction' | 'simulation';
export type OsirisHistoryAvailability = 'available' | 'partial' | 'unavailable';

export interface OsirisHistoricalRecordInput {
  readonly id: string;
  readonly seriesId: string;
  readonly subjectId: string;
  readonly metric: string;
  readonly value: number | string | boolean | null;
  readonly unit: string | null;
  readonly validTime: string;
  readonly publishedAt: string;
  readonly observedAt: string;
  readonly evidenceClass: OsirisEvidenceClass;
  readonly availability: OsirisHistoryAvailability;
  readonly revision: number;
  readonly supersedes: string | null;
  readonly sourceRefs: readonly string[];
  readonly assumptions: readonly string[];
  readonly geometry: Readonly<Record<string, unknown>> | null;
  readonly metadata: Readonly<Record<string, unknown>>;
}

export interface OsirisHistoricalSourceInput {
  readonly id: string;
  readonly sourceUrl: string;
  readonly recordUrl: string | null;
  readonly license: string;
  readonly recordLicense: string | null;
  readonly redistribution: 'permitted' | 'permitted_with_attribution' | 'record_license_required';
  readonly rights: ReviewedWorldEvidence['source']['rights'];
  readonly verification: ReviewedWorldEvidence['review']['verification'];
  readonly sensitivity: 'public_economic' | 'public_aggregate' | 'public_event';
}

export interface OsirisHistoricalSignalInput {
  readonly record: OsirisHistoricalRecordInput;
  readonly digest: string;
  readonly availableAt: string;
  readonly freshUntil: string | null;
  readonly kind: OsirisHistoryKind;
  readonly projection: {
    readonly domain: WorldDomain;
    readonly polarity: EvidencePolarity;
    readonly summary: string;
    readonly quality: number;
  };
}

export interface OsirisHistoryBatchInput {
  readonly contract: typeof OSIRIS_WORLD_HISTORY_CONTRACT;
  readonly asOf: string;
  readonly sources: readonly OsirisHistoricalSourceInput[];
  readonly signals: readonly OsirisHistoricalSignalInput[];
}

export interface OsirisHistoricalSignalTrace {
  readonly evidenceId: string;
  readonly recordId: string;
  readonly seriesId: string;
  readonly signalVersion: string;
  readonly digest: string;
  readonly kind: OsirisHistoryKind;
  readonly evidenceClass: OsirisEvidenceClass;
  readonly availability: OsirisHistoryAvailability;
  readonly revision: number;
  readonly supersedes: string | null;
  readonly validTime: string;
  readonly publishedAt: string;
  readonly observedAt: string;
  readonly availableAt: string;
  readonly freshUntil: string | null;
  readonly sourceRefs: readonly string[];
  readonly sources: readonly OsirisHistoricalSourceInput[];
  readonly assumptions: readonly string[];
}

export interface OsirisHistoryBridgeResult {
  readonly contract: typeof MIDAS_OSIRIS_HISTORY_BRIDGE_CONTRACT;
  readonly upstreamContract: typeof OSIRIS_WORLD_HISTORY_CONTRACT;
  readonly asOf: string;
  readonly evidence: readonly ReviewedWorldEvidence[];
  readonly traces: readonly OsirisHistoricalSignalTrace[];
  readonly exclusions: readonly {
    readonly recordId: string;
    readonly reason: 'valid_after_cutoff' | 'published_after_cutoff' | 'available_after_cutoff' | 'superseded_revision';
  }[];
  readonly deduplication: {
    readonly receivedCount: number;
    readonly uniqueCount: number;
    readonly duplicateRecordIds: readonly string[];
  };
  readonly decision: {
    readonly action: 'HOLD' | 'REVIEW';
    readonly orderIntentCount: 0;
    readonly executable: false;
    readonly reasons: readonly string[];
  };
}
