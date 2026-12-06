import type { ReviewedWorldEvidence } from '@/lib/intelligence/world/contracts';

export const MOMENTUM_RADAR_CONTRACT = 'midas.momentum-radar/1' as const;
export const MOMENTUM_RADAR_METHOD = 'relative-log-return-v1' as const;

export interface MomentumWindow {
  readonly sessions: number;
  readonly weight: number;
}

export interface MomentumRadarPolicy {
  readonly baseCurrency: string;
  readonly windows: readonly MomentumWindow[];
  readonly minimumGroupMembers: number;
  readonly tieTolerance: number;
}

export interface MomentumPricePoint {
  readonly session: string;
  readonly observedAt: string;
  readonly availableAt: string;
  readonly adjustedTotalReturnPrice: number;
  readonly fxToBase: number;
}

export interface MomentumInstrumentSeries {
  readonly instrumentId: string;
  readonly label: string;
  readonly country: string;
  readonly sector: string;
  readonly industry: string;
  readonly currency: string;
  readonly benchmarkId: string;
  readonly points: readonly MomentumPricePoint[];
}

export interface MomentumDataset {
  readonly datasetId: string;
  readonly asOf: string;
  readonly source: {
    readonly id: string;
    readonly system: ReviewedWorldEvidence['source']['system'] | 'authorized_market_data';
    readonly sourceUrl: string;
    readonly license: string;
    readonly rights: ReviewedWorldEvidence['source']['rights'];
    readonly redistribution: NonNullable<ReviewedWorldEvidence['source']['observation']>['redistribution'];
    readonly coverage: string;
    readonly observedAt: string;
    readonly availableAt: string;
    readonly freshUntil: string;
    readonly priceBasis: 'adjusted_total_return' | 'unadjusted' | 'unknown';
  };
  readonly instruments: readonly MomentumInstrumentSeries[];
  readonly benchmarks: readonly MomentumInstrumentSeries[];
}

export type MomentumUnavailableReason =
  | 'feature_disabled'
  | 'source_rights_unverified'
  | 'redistribution_not_permitted'
  | 'source_metadata_invalid'
  | 'stale_source'
  | 'unsupported_price_basis'
  | 'invalid_policy'
  | 'instrument_metadata_invalid'
  | 'benchmark_missing'
  | 'insufficient_history'
  | 'non_finite_data'
  | 'invalid_timestamp'
  | 'future_data_only'
  | 'duplicate_session'
  | 'unaligned_history'
  | 'permission_denied'
  | 'cache_unavailable'
  | 'request_budget_exhausted'
  | 'data_load_failed';

export interface MomentumScore {
  readonly instrumentId: string;
  readonly label: string;
  readonly country: string;
  readonly sector: string;
  readonly industry: string;
  readonly currency: string;
  readonly benchmarkId: string;
  readonly score: number;
  readonly rank: number;
  readonly previousRank: number | null;
  readonly rankChange: number | null;
  readonly rotation: 'new' | 'up' | 'down' | 'unchanged';
  readonly windowScores: readonly { sessions: number; relativeLogReturnPct: number }[];
}

export interface MomentumGroupScore {
  readonly dimension: 'country' | 'sector' | 'industry';
  readonly entityId: string;
  readonly label: string;
  readonly parentIds: readonly string[];
  readonly score: number;
  readonly memberCount: number;
  readonly rank: number;
}

export interface MomentumRadarReport {
  readonly contract: typeof MOMENTUM_RADAR_CONTRACT;
  readonly method: typeof MOMENTUM_RADAR_METHOD;
  readonly status: 'available' | 'unavailable';
  readonly asOf: string;
  readonly source: MomentumDataset['source'];
  readonly policy: MomentumRadarPolicy;
  readonly scores: readonly MomentumScore[];
  readonly groups: readonly MomentumGroupScore[];
  readonly unavailable: readonly { instrumentId: string; reasons: readonly MomentumUnavailableReason[] }[];
  readonly decision: {
    readonly action: 'HOLD' | 'REVIEW';
    readonly authority: 'analysis_only';
    readonly orderIntentCount: 0;
    readonly executable: false;
    readonly meaning: 'relative_price_context_not_capital_flows_or_gain_probability';
  };
}

export interface MomentumRadarSelection {
  readonly countries?: readonly string[];
  readonly sectors?: readonly string[];
  readonly industries?: readonly string[];
  readonly watchlist?: readonly string[];
}

export interface MomentumRadarView {
  readonly report: MomentumRadarReport;
  readonly visibleScores: readonly MomentumScore[];
}
