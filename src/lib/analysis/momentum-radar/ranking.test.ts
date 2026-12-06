import assert from 'node:assert/strict';
import test from 'node:test';
import type { MomentumDataset, MomentumInstrumentSeries, MomentumRadarPolicy } from './contracts.ts';
import { rankMomentumDataset, selectMomentumView } from './ranking.ts';

const AS_OF = '2026-10-25T12:00:00Z';
const POLICY: MomentumRadarPolicy = {
  baseCurrency: 'EUR', windows: [{ sessions: 1, weight: 0.4 }, { sessions: 2, weight: 0.6 }],
  minimumGroupMembers: 1, tieTolerance: 1e-10,
};

function series(
  instrumentId: string,
  prices: readonly number[],
  overrides: Partial<MomentumInstrumentSeries> = {},
): MomentumInstrumentSeries {
  return {
    instrumentId, label: instrumentId, country: 'FR', sector: 'Technology', industry: 'Software',
    currency: 'EUR', benchmarkId: 'BENCH',
    points: prices.map((adjustedTotalReturnPrice, index) => ({
      session: `2026-10-${String(20 + index).padStart(2, '0')}`,
      observedAt: `2026-10-${String(20 + index).padStart(2, '0')}T17:00:00Z`,
      availableAt: `2026-10-${String(20 + index).padStart(2, '0')}T17:05:00Z`,
      adjustedTotalReturnPrice, fxToBase: 1,
    })),
    ...overrides,
  };
}

function dataset(instruments: readonly MomentumInstrumentSeries[]): MomentumDataset {
  return {
    datasetId: 'authorized-eod', asOf: AS_OF,
    source: {
      id: 'licensed-feed', system: 'authorized_market_data', sourceUrl: 'https://data.example.test/eod',
      license: 'internal analysis license', rights: 'verified', redistribution: 'permitted',
      coverage: 'test universe', observedAt: '2026-10-24T17:00:00Z', availableAt: '2026-10-24T17:05:00Z',
      freshUntil: '2026-10-26T00:00:00Z', priceBasis: 'adjusted_total_return',
    },
    instruments,
    benchmarks: [series('BENCH', [100, 101, 102], { benchmarkId: 'BENCH', sector: 'Benchmark', industry: 'Index' })],
  };
}

test('ranks instruments and country, sector and industry groups deterministically with ties', () => {
  const report = rankMomentumDataset(dataset([
    series('AAA', [100, 110, 121]),
    series('BBB', [200, 220, 242]),
    series('CCC', [100, 101, 101], { country: 'US', sector: 'Health', industry: 'Biotech' }),
  ]), POLICY, { AAA: 2, BBB: 1, CCC: 3 });
  assert.equal(report.status, 'available');
  assert.deepEqual(report.scores.map(({ instrumentId, rank }) => [instrumentId, rank]), [['AAA', 1], ['BBB', 1], ['CCC', 3]]);
  assert.deepEqual(report.scores.map(({ instrumentId, rotation }) => [instrumentId, rotation]), [['AAA', 'up'], ['BBB', 'unchanged'], ['CCC', 'unchanged']]);
  assert.deepEqual(new Set(report.groups.map((group) => group.dimension)), new Set(['country', 'sector', 'industry']));
  assert.equal(report.decision.orderIntentCount, 0);
  assert.equal(report.decision.executable, false);
  assert.equal(report.decision.meaning, 'relative_price_context_not_capital_flows_or_gain_probability');
});

test('uses adjusted base-currency values and exposes the method, currency and source metadata', () => {
  const eurAsset = series('EUR-ASSET', [100, 100, 100], {
    points: series('x', [100, 100, 100]).points.map((point, index) => ({ ...point, fxToBase: [1, 1.1, 1.2][index] })),
  });
  const report = rankMomentumDataset(dataset([eurAsset]), POLICY);
  assert.equal(report.contract, 'midas.momentum-radar/1');
  assert.equal(report.method, 'relative-log-return-v1');
  assert.equal(report.policy.baseCurrency, 'EUR');
  assert.equal(report.scores[0].currency, 'EUR');
  assert.ok(report.scores[0].score > 0);
  assert.equal(report.source.coverage, 'test universe');
});

test('fails closed on insufficient, non-finite, duplicate, gapped and unaligned history', () => {
  const short = series('SHORT', [100, 101]);
  const nonFinite = series('NAN', [100, Number.NaN, 102]);
  const duplicate = series('DUP', [100, 101, 102], {
    points: series('x', [100, 101, 102]).points.map((point, index) => index === 2 ? { ...point, session: '2026-10-21' } : point),
  });
  const gap = series('GAP', [100, 101, 102], {
    points: series('x', [100, 101, 102]).points.map((point, index) => index === 1 ? { ...point, session: '2026-10-19' } : point),
  });
  const report = rankMomentumDataset(dataset([short, nonFinite, duplicate, gap]), POLICY);
  assert.deepEqual(Object.fromEntries(report.unavailable.map((item) => [item.instrumentId, item.reasons[0]])), {
    SHORT: 'insufficient_history', NAN: 'non_finite_data', DUP: 'duplicate_session', GAP: 'unaligned_history',
  });
  assert.equal(report.status, 'unavailable');
  assert.equal(report.decision.action, 'HOLD');
});

test('does not leak observations or publications available after the requested cutoff', () => {
  const futureWinner = series('FUTURE', [100, 101, 500], {
    points: series('x', [100, 101, 500]).points.map((point, index) => index === 2
      ? { ...point, observedAt: '2026-10-26T17:00:00Z', availableAt: '2026-10-26T17:05:00Z' } : point),
  });
  const report = rankMomentumDataset(dataset([futureWinner]), POLICY);
  assert.deepEqual(report.unavailable, [{ instrumentId: 'FUTURE', reasons: ['insufficient_history'] }]);
  assert.equal(report.scores.length, 0);
});

test('rejects stale, unlicensed, non-adjusted or malformed source contracts', () => {
  const cases = [
    [{ rights: 'unknown' as const }, 'source_rights_unverified'],
    [{ redistribution: 'record_license_required' as const }, 'redistribution_not_permitted'],
    [{ freshUntil: '2026-10-24T00:00:00Z' }, 'stale_source'],
    [{ priceBasis: 'unadjusted' as const }, 'unsupported_price_basis'],
    [{ sourceUrl: 'http://insecure.test' }, 'source_metadata_invalid'],
  ] as const;
  for (const [override, reason] of cases) {
    const input = dataset([series('AAA', [100, 101, 102])]);
    const report = rankMomentumDataset({ ...input, source: { ...input.source, ...override } }, POLICY);
    assert.deepEqual(report.unavailable, [{ instrumentId: '*', reasons: [reason] }]);
  }
});

test('applies filters and watchlists without mutating the shared report', () => {
  const report = rankMomentumDataset(dataset([
    series('AAA', [100, 110, 121]),
    series('BBB', [100, 101, 102], { country: 'US', sector: 'Health', industry: 'Biotech' }),
  ]), POLICY);
  const first = selectMomentumView(report, { countries: ['FR'], watchlist: ['AAA'] });
  const second = selectMomentumView(report, { countries: ['US'] });
  assert.deepEqual(first.visibleScores.map((score) => score.instrumentId), ['AAA']);
  assert.deepEqual(second.visibleScores.map((score) => score.instrumentId), ['BBB']);
  assert.equal(report.scores.length, 2);
});
