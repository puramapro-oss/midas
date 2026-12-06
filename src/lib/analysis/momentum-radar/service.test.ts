import assert from 'node:assert/strict';
import test from 'node:test';
import type { MomentumDataset, MomentumRadarPolicy, MomentumRadarReport } from './contracts.ts';
import { createMomentumRadarService, type MomentumRadarCache } from './service.ts';

const asOf = '2026-10-25T12:00:00Z';
const policy: MomentumRadarPolicy = {
  baseCurrency: 'EUR', windows: [{ sessions: 1, weight: 1 }], minimumGroupMembers: 1, tieTolerance: 0,
};

function data(): MomentumDataset {
  const points = [100, 110].map((adjustedTotalReturnPrice, index) => ({
    session: `2026-10-${20 + index}`, observedAt: `2026-10-${20 + index}T17:00:00Z`,
    availableAt: `2026-10-${20 + index}T17:05:00Z`, adjustedTotalReturnPrice, fxToBase: 1,
  }));
  const base = { label: 'Asset', country: 'FR', sector: 'Tech', industry: 'Software', currency: 'EUR', benchmarkId: 'BENCH', points };
  return {
    datasetId: 'feed', asOf,
    source: {
      id: 'licensed', system: 'authorized_market_data', sourceUrl: 'https://data.example.test', license: 'test',
      rights: 'verified', redistribution: 'permitted', coverage: 'test', observedAt: points[1].observedAt,
      availableAt: points[1].availableAt, freshUntil: '2026-10-26T00:00:00Z', priceBasis: 'adjusted_total_return',
    },
    instruments: [{ instrumentId: 'AAA', ...base }],
    benchmarks: [{ instrumentId: 'BENCH', ...base, label: 'Benchmark', points: points.map((point, index) => ({ ...point, adjustedTotalReturnPrice: 100 + index })) }],
  };
}

class MemoryCache implements MomentumRadarCache {
  values = new Map<string, MomentumRadarReport>();
  writes = 0;
  async get(key: string) { return this.values.get(key) ?? null; }
  async set(key: string, value: MomentumRadarReport) { this.writes++; this.values.set(key, value); }
}

test('is disabled by default and never invokes the provider loader', async () => {
  let loads = 0;
  const read = createMomentumRadarService({ authorize: async () => true, load: async () => { loads++; return data(); } });
  const view = await read({ principalId: 'user-a', dataScopeKey: 'tenant-a', datasetId: 'feed', asOf, policy });
  assert.equal(loads, 0);
  assert.equal(view.report.status, 'unavailable');
  assert.deepEqual(view.report.unavailable[0].reasons, ['feature_disabled']);
  assert.equal(view.report.decision.orderIntentCount, 0);
});

test('deduplicates concurrent loads, caches results and keeps scopes isolated', async () => {
  let loads = 0;
  const cache = new MemoryCache();
  const read = createMomentumRadarService({ cache, authorize: async () => true, load: async () => { loads++; await Promise.resolve(); return data(); } });
  const request = { enabled: true, principalId: 'user-a', dataScopeKey: 'shared-authorized', datasetId: 'feed', asOf, policy } as const;
  const [first, second] = await Promise.all([read(request), read(request)]);
  assert.equal(loads, 1);
  assert.equal(first.report.status, 'available');
  assert.equal(second.report.status, 'available');
  await read(request);
  assert.equal(loads, 1);
  await read({ ...request, dataScopeKey: 'tenant-private' });
  assert.equal(loads, 2);
  assert.equal(cache.writes, 2);
});

test('applies user selection after shared caching and never stores it in the report', async () => {
  const cache = new MemoryCache();
  const read = createMomentumRadarService({ cache, authorize: async () => true, load: async () => data() });
  const request = { enabled: true, principalId: 'user-a', dataScopeKey: 'shared-authorized', datasetId: 'feed', asOf, policy } as const;
  const hidden = await read({ ...request, selection: { watchlist: ['OTHER'] } });
  const visible = await read({ ...request, selection: { watchlist: ['AAA'] } });
  assert.equal(hidden.visibleScores.length, 0);
  assert.deepEqual(visible.visibleScores.map((score) => score.instrumentId), ['AAA']);
  assert.equal(visible.report.scores.length, 1);
});

test('returns unavailable without fallback values when loading fails', async () => {
  const read = createMomentumRadarService({ authorize: async () => true, load: async () => { throw new Error('provider unavailable'); } });
  const view = await read({ enabled: true, principalId: 'user-a', dataScopeKey: 'tenant-a', datasetId: 'feed', asOf, policy });
  assert.equal(view.report.status, 'unavailable');
  assert.deepEqual(view.report.unavailable[0].reasons, ['data_load_failed']);
  assert.equal(view.visibleScores.length, 0);
});

test('rejects unsafe scope keys before loading', async () => {
  let loads = 0;
  const read = createMomentumRadarService({ authorize: async () => true, load: async () => { loads++; return data(); } });
  await assert.rejects(read({ enabled: true, principalId: 'user-a', dataScopeKey: 'tenant/../../other', datasetId: 'feed', asOf, policy }), /data scope/);
  assert.equal(loads, 0);
});

test('enforces server authorization before cache or provider access', async () => {
  let loads = 0;
  const read = createMomentumRadarService({ authorize: async (principal, scope) => principal === 'owner' && scope === 'tenant-a', load: async () => { loads++; return data(); } });
  const denied = await read({ enabled: true, principalId: 'other', dataScopeKey: 'tenant-a', datasetId: 'feed', asOf, policy });
  assert.deepEqual(denied.report.unavailable[0].reasons, ['permission_denied']);
  assert.equal(loads, 0);
});

test('fails closed when server authorization is unavailable', async () => {
  let loads = 0;
  const read = createMomentumRadarService({
    authorize: async () => { throw new Error('authorization backend unavailable'); },
    load: async () => { loads++; return data(); },
  });
  const denied = await read({ enabled: true, principalId: 'user-a', dataScopeKey: 'tenant-a', datasetId: 'feed', asOf, policy });
  assert.deepEqual(denied.report.unavailable[0].reasons, ['permission_denied']);
  assert.equal(loads, 0);
});

test('fails closed when the concurrent load budget is exhausted', async () => {
  let release!: () => void;
  const read = createMomentumRadarService({
    maxConcurrentLoads: 1, authorize: async () => true,
    load: async () => new Promise<MomentumDataset>((resolve) => { release = () => resolve(data()); }),
  });
  const first = read({ enabled: true, principalId: 'user-a', dataScopeKey: 'scope-a', datasetId: 'feed', asOf, policy });
  await Promise.resolve();
  await Promise.resolve();
  const refused = await read({ enabled: true, principalId: 'user-b', dataScopeKey: 'scope-b', datasetId: 'feed', asOf, policy });
  assert.deepEqual(refused.report.unavailable[0].reasons, ['request_budget_exhausted']);
  release();
  assert.equal((await first).report.status, 'available');
});
