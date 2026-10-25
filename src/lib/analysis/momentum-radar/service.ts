import { createSingleFlight } from '@/lib/cache/single-flight';
import type {
  MomentumDataset,
  MomentumRadarPolicy,
  MomentumRadarReport,
  MomentumRadarSelection,
  MomentumRadarView,
} from './contracts';
import { rankMomentumDataset, selectMomentumView } from './ranking';

export interface MomentumRadarCache {
  get(key: string): Promise<MomentumRadarReport | null>;
  set(key: string, value: MomentumRadarReport, ttlSeconds: number): Promise<void>;
}

export interface MomentumRadarRequest {
  readonly enabled?: boolean;
  readonly principalId: string;
  readonly dataScopeKey: string;
  readonly datasetId: string;
  readonly asOf: string;
  readonly policy: MomentumRadarPolicy;
  readonly previousRanks?: Readonly<Record<string, number>>;
  readonly selection?: MomentumRadarSelection;
}

export interface MomentumRadarServiceOptions {
  readonly authorize: (principalId: string, dataScopeKey: string) => Promise<boolean>;
  readonly load: (request: Pick<MomentumRadarRequest, 'dataScopeKey' | 'datasetId' | 'asOf'>) => Promise<MomentumDataset>;
  readonly cache?: MomentumRadarCache;
  readonly cacheTtlSeconds?: number;
  readonly maxConcurrentLoads?: number;
}

const SAFE_KEY = /^[a-zA-Z0-9:_.-]{1,128}$/;

export function createMomentumRadarService(options: MomentumRadarServiceOptions) {
  const singleFlight = createSingleFlight(options.maxConcurrentLoads ?? 16);
  const ttl = options.cacheTtlSeconds ?? 300;
  if (!Number.isInteger(ttl) || ttl < 1) throw new Error('Invalid momentum radar cache TTL');

  return async function readMomentumRadar(request: MomentumRadarRequest): Promise<MomentumRadarView> {
    if (!request.enabled) {
      const unavailable = disabledReport(request);
      return selectMomentumView(unavailable, request.selection);
    }
    if (!SAFE_KEY.test(request.principalId) || !SAFE_KEY.test(request.dataScopeKey)
      || !SAFE_KEY.test(request.datasetId)) throw new Error('Invalid momentum radar identity or data scope');
    let authorized = false;
    try {
      authorized = await options.authorize(request.principalId, request.dataScopeKey);
    } catch {
      // Authorization outages must fail closed without exposing provider details.
    }
    if (!authorized) {
      return selectMomentumView(unavailableReport(request, 'permission_denied'), request.selection);
    }
    const key = [request.dataScopeKey, request.datasetId, request.asOf, JSON.stringify(request.policy), JSON.stringify(request.previousRanks ?? {})].join('|');
    let report: MomentumRadarReport | null;
    try {
      report = await options.cache?.get(key) ?? null;
    } catch {
      return selectMomentumView(unavailableReport(request, 'cache_unavailable'), request.selection);
    }
    if (!report) {
      try {
        report = await singleFlight(key, async () => {
          const cached = await options.cache?.get(key);
          if (cached) return cached;
          const dataset = await options.load({ dataScopeKey: request.dataScopeKey, datasetId: request.datasetId, asOf: request.asOf });
          const result = rankMomentumDataset(dataset, request.policy, request.previousRanks);
          await options.cache?.set(key, result, ttl);
          return result;
        });
      } catch (error) {
        const reason = error instanceof Error && /concurrent cache loads/.test(error.message)
          ? 'request_budget_exhausted' : 'data_load_failed';
        report = unavailableReport(request, reason);
      }
    }
    return selectMomentumView(report, request.selection);
  };
}

function emptySource(asOf: string): MomentumDataset['source'] {
  return {
    id: 'unavailable', system: 'authorized_market_data', sourceUrl: 'https://invalid.example/',
    license: 'unavailable', rights: 'unknown', redistribution: 'record_license_required', coverage: 'unavailable',
    observedAt: asOf, availableAt: asOf, freshUntil: asOf, priceBasis: 'unknown',
  };
}

function unavailableReport(
  request: MomentumRadarRequest,
  reason: 'feature_disabled' | 'permission_denied' | 'cache_unavailable' | 'request_budget_exhausted' | 'data_load_failed',
): MomentumRadarReport {
  return {
    contract: 'midas.momentum-radar/1', method: 'relative-log-return-v1', status: 'unavailable',
    asOf: request.asOf, source: emptySource(request.asOf), policy: request.policy, scores: [], groups: [],
    unavailable: [{ instrumentId: '*', reasons: [reason] }],
    decision: {
      action: 'HOLD', authority: 'analysis_only', orderIntentCount: 0, executable: false,
      meaning: 'relative_price_context_not_capital_flows_or_gain_probability',
    },
  };
}

function disabledReport(request: MomentumRadarRequest) {
  return unavailableReport(request, 'feature_disabled');
}
