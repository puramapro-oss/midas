import test from 'node:test';
import assert from 'node:assert/strict';
// Test-only JavaScript source harness.
import { sourceLoader, TestResponse } from '../../../audits/midas-t4-20261012/source-loader.mjs';
// Shared deterministic fixture, also used by real PDF QA.
import { syntheticHistory } from '../../../audits/midas-t4-20261012/synthetic-history.mjs';
const rows = syntheticHistory();
function setup(mode = 'ok') {
  let start = 0;
  const query = { select() { return this; }, eq() { return this; }, lte() { return this; }, order() { return this; }, range(from: number) { start = from; return this; },
    abortSignal() { return Promise.resolve(mode === 'db-error' ? { data: null, error: { message: 'PRIVATE_DB_DIAGNOSTIC' }, count: null } : {
      data: mode === 'partial' && start ? [] : rows.slice(start, start + 37).map((t: { pnl_basis: string }) => ({ ...t, pnl_basis: mode === 'basis' ? null : t.pnl_basis })), count: rows.length, error: null }); } };
  const db = { auth: { getUser: async () => ({ data: { user: mode === 'anon' ? null : { id: 'owner' } }, error: null }) }, from: () => query };
  return sourceLoader({ 'next/server': { NextResponse: TestResponse }, 'next/headers': { cookies: async () => ({ getAll: () => [] }) },
    '@/lib/supabase/request-client': { createReadOnlyServerClient: () => db }, '@/lib/trading/paper-manual': {}, '@/lib/utils/rate-limiter': {} });
}
test('actual GET paper handler: 120 positions, 10 displayed, gross1200 fees240 net960', async () => {
  const route = setup()('src/app/api/paper/trades/route.ts');
  const response = await route.GET(new Request('https://local.test/api/paper/trades?offset=100&limit=10'));
  assert.equal(response.status, 200); assert.equal(response.headers.get('cache-control'), 'private, no-store');
  const body = await response.json(); assert.equal(body.trades.length, 10); assert.equal(body.stats.total, 120);
  assert.equal(body.stats.totalPnl, 960); assert.equal(body.stats.totalFees, 240); assert.equal(body.stats.grossPnl, 1200);
});
test('actual paper/CSV/JSON handlers never return valid totals for failed, partial or unknown-basis history', async () => {
  for (const path of ['paper/trades', 'export/report', 'export/trades']) for (const [mode, code] of [['db-error', 'HISTORY_UNAVAILABLE'], ['partial', 'HISTORY_INCOMPLETE'], ['basis', 'HISTORY_BASIS_UNKNOWN']]) {
    const response = await setup(mode)(`src/app/api/${path}/route.ts`).GET(new Request(`https://local.test/api/${path}`));
    assert.equal(response.status, 503, path + mode); const body = await response.json();
    assert.equal(body.code, code); assert.equal(body.stats, undefined); assert.equal(body.summary, undefined); assert.equal(body.trades, undefined);
    assert(!JSON.stringify(body).includes('PRIVATE_DB_DIAGNOSTIC'));
  }
});
test('actual JSON and CSV handlers share full-history units and totals', async () => {
  const report = await (await setup()('src/app/api/export/report/route.ts').GET(new Request('https://local.test/api/export/report'))).json();
  assert.equal(report.summary.netPnl, 960); assert.equal(report.scope.currency, 'USDT');
  const csv = await setup()('src/app/api/export/trades/route.ts').GET(new Request('https://local.test/api/export/trades'));
  assert.equal(csv.status, 200); assert.equal((await csv.text()).split('\r\n').length, 122);
});
test('actual paper handler returns 401 for anonymous and 400 for invalid page', async () => {
  assert.equal((await setup('anon')('src/app/api/paper/trades/route.ts').GET(new Request('https://local.test/'))).status, 401);
  assert.equal((await setup()('src/app/api/paper/trades/route.ts').GET(new Request('https://local.test/?limit=0'))).status, 400);
});
