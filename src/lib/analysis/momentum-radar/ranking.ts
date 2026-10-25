import {
  MOMENTUM_RADAR_CONTRACT,
  MOMENTUM_RADAR_METHOD,
  type MomentumDataset,
  type MomentumGroupScore,
  type MomentumInstrumentSeries,
  type MomentumRadarPolicy,
  type MomentumRadarReport,
  type MomentumRadarSelection,
  type MomentumRadarView,
  type MomentumScore,
  type MomentumUnavailableReason,
} from './contracts';

const VALID_CURRENCY = /^[A-Z]{3,8}$/;
const VALID_SESSION = /^\d{4}-\d{2}-\d{2}$/;

function validZonedTimestamp(value: string): boolean {
  return /(?:Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value));
}

function sourceFailure(dataset: MomentumDataset): MomentumUnavailableReason | null {
  const source = dataset.source;
  if (!validZonedTimestamp(dataset.asOf) || !validZonedTimestamp(source.observedAt)
    || !validZonedTimestamp(source.availableAt) || !validZonedTimestamp(source.freshUntil)
    || !/^https:\/\//.test(source.sourceUrl) || !source.license.trim() || !source.coverage.trim()) {
    return 'source_metadata_invalid';
  }
  if (source.rights !== 'verified') return 'source_rights_unverified';
  if (source.redistribution === 'record_license_required') return 'redistribution_not_permitted';
  if (Date.parse(source.availableAt) > Date.parse(dataset.asOf)) return 'source_metadata_invalid';
  if (Date.parse(source.freshUntil) < Date.parse(dataset.asOf)) return 'stale_source';
  if (source.priceBasis !== 'adjusted_total_return') return 'unsupported_price_basis';
  return null;
}

function validPolicy(policy: MomentumRadarPolicy): boolean {
  return VALID_CURRENCY.test(policy.baseCurrency)
    && Number.isInteger(policy.minimumGroupMembers) && policy.minimumGroupMembers > 0
    && Number.isFinite(policy.tieTolerance) && policy.tieTolerance >= 0
    && policy.windows.length > 0
    && policy.windows.every((window) => Number.isInteger(window.sessions) && window.sessions > 0
      && Number.isFinite(window.weight) && window.weight > 0)
    && Math.abs(policy.windows.reduce((sum, window) => sum + window.weight, 0) - 1) <= 1e-9;
}

function seriesFailure(series: MomentumInstrumentSeries, asOfMs: number, requiredSessions: number): MomentumUnavailableReason | null {
  if (!series.instrumentId.trim() || !series.label.trim() || !series.country.trim()
    || !series.sector.trim() || !series.industry.trim() || !series.benchmarkId.trim()
    || !VALID_CURRENCY.test(series.currency)) return 'instrument_metadata_invalid';
  if (series.points.some((point) => !VALID_SESSION.test(point.session)
    || !validZonedTimestamp(point.observedAt) || !validZonedTimestamp(point.availableAt))) return 'invalid_timestamp';
  const visible = series.points.filter((point) => Date.parse(point.observedAt) <= asOfMs && Date.parse(point.availableAt) <= asOfMs);
  if (visible.length === 0 && series.points.length > 0) return 'future_data_only';
  if (visible.some((point) => !Number.isFinite(point.adjustedTotalReturnPrice)
    || !Number.isFinite(point.fxToBase) || point.adjustedTotalReturnPrice <= 0 || point.fxToBase <= 0)) return 'non_finite_data';
  if (new Set(visible.map((point) => point.session)).size !== visible.length) return 'duplicate_session';
  if (visible.length < requiredSessions + 1) return 'insufficient_history';
  return null;
}

function visiblePoints(series: MomentumInstrumentSeries, asOfMs: number) {
  return series.points
    .filter((point) => Date.parse(point.observedAt) <= asOfMs && Date.parse(point.availableAt) <= asOfMs)
    .slice()
    .sort((left, right) => left.session.localeCompare(right.session));
}

function calculateInstrumentScore(
  series: MomentumInstrumentSeries,
  benchmark: MomentumInstrumentSeries,
  policy: MomentumRadarPolicy,
  asOfMs: number,
): { score: number; windows: MomentumScore['windowScores'] } | MomentumUnavailableReason {
  const assetPoints = visiblePoints(series, asOfMs);
  const benchmarkPoints = visiblePoints(benchmark, asOfMs);
  const benchmarkBySession = new Map(benchmarkPoints.map((point) => [point.session, point]));
  const requiredSessions = Math.max(...policy.windows.map((window) => window.sessions));
  const assetCalendar = assetPoints.slice(-(requiredSessions + 1)).map((point) => point.session);
  const benchmarkCalendar = benchmarkPoints.slice(-(requiredSessions + 1)).map((point) => point.session);
  if (assetCalendar.length !== benchmarkCalendar.length
    || assetCalendar.some((session, index) => session !== benchmarkCalendar[index])) return 'unaligned_history';
  const windows: { sessions: number; relativeLogReturnPct: number }[] = [];
  let score = 0;
  for (const window of policy.windows) {
    const end = assetPoints.at(-1);
    const start = assetPoints.at(-(window.sessions + 1));
    if (!start || !end) return 'insufficient_history';
    const benchmarkStart = benchmarkBySession.get(start.session);
    const benchmarkEnd = benchmarkBySession.get(end.session);
    if (!benchmarkStart || !benchmarkEnd) return 'unaligned_history';
    const values = [start, end, benchmarkStart, benchmarkEnd]
      .map((point) => point.adjustedTotalReturnPrice * point.fxToBase);
    if (values.some((value) => !Number.isFinite(value) || value <= 0)) return 'non_finite_data';
    const relativeLogReturnPct = 100 * Math.log((values[1] / values[0]) / (values[3] / values[2]));
    score += relativeLogReturnPct * window.weight;
    windows.push({ sessions: window.sessions, relativeLogReturnPct });
  }
  return { score, windows };
}

function assignRanks<T extends { readonly score: number; readonly entityId?: string; readonly instrumentId?: string }>(
  values: readonly T[], tolerance: number,
): (T & { rank: number })[] {
  const sorted = values.slice().sort((left, right) => right.score - left.score
    || (left.entityId ?? left.instrumentId ?? '').localeCompare(right.entityId ?? right.instrumentId ?? ''));
  let rank = 0;
  let priorScore: number | null = null;
  return sorted.map((value, index) => {
    if (priorScore === null || Math.abs(value.score - priorScore) > tolerance) rank = index + 1;
    priorScore = value.score;
    return { ...value, rank };
  });
}

function buildGroups(scores: readonly MomentumScore[], policy: MomentumRadarPolicy): MomentumGroupScore[] {
  const definitions = scores.flatMap((score) => [
    { dimension: 'country' as const, entityId: score.country, label: score.country, parentIds: [] as string[] },
    { dimension: 'sector' as const, entityId: `${score.country}/${score.sector}`, label: score.sector, parentIds: [score.country] },
    { dimension: 'industry' as const, entityId: `${score.country}/${score.sector}/${score.industry}`, label: score.industry, parentIds: [score.country, `${score.country}/${score.sector}`] },
  ].map((group) => ({ ...group, score: score.score })));
  const grouped = new Map<string, typeof definitions>();
  for (const definition of definitions) {
    const key = `${definition.dimension}:${definition.entityId}`;
    grouped.set(key, [...(grouped.get(key) ?? []), definition]);
  }
  const results: MomentumGroupScore[] = [];
  for (const dimension of ['country', 'sector', 'industry'] as const) {
    const values = [...grouped.values()].filter((members) => members[0]?.dimension === dimension)
      .filter((members) => members.length >= policy.minimumGroupMembers)
      .map((members) => ({
        dimension, entityId: members[0].entityId, label: members[0].label,
        parentIds: members[0].parentIds, memberCount: members.length,
        score: members.reduce((sum, member) => sum + member.score, 0) / members.length,
      }));
    results.push(...assignRanks(values, policy.tieTolerance));
  }
  return results;
}

export function rankMomentumDataset(
  dataset: MomentumDataset,
  policy: MomentumRadarPolicy,
  previousRanks: Readonly<Record<string, number>> = {},
): MomentumRadarReport {
  const base = {
    contract: MOMENTUM_RADAR_CONTRACT,
    method: MOMENTUM_RADAR_METHOD,
    asOf: dataset.asOf,
    source: dataset.source,
    policy,
    decision: {
      action: 'HOLD' as const,
      authority: 'analysis_only' as const,
      orderIntentCount: 0 as const,
      executable: false as const,
      meaning: 'relative_price_context_not_capital_flows_or_gain_probability' as const,
    },
  };
  const globalFailure = sourceFailure(dataset) ?? (!validPolicy(policy) ? 'invalid_policy' : null);
  if (globalFailure) return { ...base, status: 'unavailable', scores: [], groups: [], unavailable: [{ instrumentId: '*', reasons: [globalFailure] }] };

  const asOfMs = Date.parse(dataset.asOf);
  const requiredSessions = Math.max(...policy.windows.map((window) => window.sessions));
  const benchmarks = new Map(dataset.benchmarks.map((series) => [series.instrumentId, series]));
  const unavailable: { instrumentId: string; reasons: readonly MomentumUnavailableReason[] }[] = [];
  const rawScores: Omit<MomentumScore, 'rank' | 'previousRank' | 'rankChange' | 'rotation'>[] = [];
  for (const series of dataset.instruments) {
    const ownFailure = seriesFailure(series, asOfMs, requiredSessions);
    const benchmark = benchmarks.get(series.benchmarkId);
    const benchmarkFailure = benchmark ? seriesFailure(benchmark, asOfMs, requiredSessions) : 'benchmark_missing';
    const failure = ownFailure ?? benchmarkFailure;
    if (failure) {
      unavailable.push({ instrumentId: series.instrumentId, reasons: [failure] });
      continue;
    }
    const calculated = calculateInstrumentScore(series, benchmark!, policy, asOfMs);
    if (typeof calculated === 'string') {
      unavailable.push({ instrumentId: series.instrumentId, reasons: [calculated] });
      continue;
    }
    rawScores.push({
      instrumentId: series.instrumentId, label: series.label, country: series.country,
      sector: series.sector, industry: series.industry, currency: series.currency,
      benchmarkId: series.benchmarkId, score: calculated.score, windowScores: calculated.windows,
    });
  }
  const scores = assignRanks(rawScores, policy.tieTolerance).map((score): MomentumScore => {
    const previousRank = previousRanks[score.instrumentId] ?? null;
    const rankChange = previousRank === null ? null : previousRank - score.rank;
    return { ...score, previousRank, rankChange, rotation: previousRank === null ? 'new' : rankChange! > 0 ? 'up' : rankChange! < 0 ? 'down' : 'unchanged' };
  });
  return {
    ...base,
    status: scores.length > 0 ? 'available' : 'unavailable',
    scores,
    groups: buildGroups(scores, policy),
    unavailable,
    decision: { ...base.decision, action: scores.length > 0 ? 'REVIEW' : 'HOLD' },
  };
}

export function selectMomentumView(report: MomentumRadarReport, selection: MomentumRadarSelection = {}): MomentumRadarView {
  const allowed = (values: readonly string[] | undefined, value: string) => !values?.length || values.includes(value);
  const watchlist = new Set(selection.watchlist ?? []);
  return {
    report,
    visibleScores: report.scores.filter((score) => allowed(selection.countries, score.country)
      && allowed(selection.sectors, score.sector) && allowed(selection.industries, score.industry)
      && (watchlist.size === 0 || watchlist.has(score.instrumentId))),
  };
}
