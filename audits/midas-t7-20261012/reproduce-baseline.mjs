// Baseline diagnostic only: evaluates existing handler bodies with synthetic IO.
// This is neither a React render nor a browser/API/integration test.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';
import assert from 'node:assert/strict';

const root = new URL('../../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');
const page = read('src/app/dashboard/paper/page.tsx');
const form = read('src/app/dashboard/paper/PaperOpenForm.tsx');
const calculator = read('src/lib/trading/paper-trading.ts');
const files = ['src/app/dashboard/paper/page.tsx', 'src/app/dashboard/paper/PaperOpenForm.tsx', 'src/lib/trading/paper-trading.ts'];
const sourceHashes = Object.fromEntries(files.map(path => [path, createHash('sha256').update(read(path)).digest('hex')]));
const zero = { total: 0, open: 0, closed: 0, wins: 0, losses: 0, winRate: 0, totalPnl: 0 };
const fetchSource = page.slice(page.indexOf('  const fetchTrades ='), page.indexOf('\n  useEffect('));
assert.ok(fetchSource.includes('setStats'));
const findings = [];

function mount(fetch) {
  const state = { trades: [{ id: 'previous' }], stats: { ...zero, total: 1, totalPnl: 42 }, error: null, loading: false };
  const scope = { fetch, EMPTY_STATS: zero };
  for (const key of ['Trades', 'Stats', 'Error', 'Loading']) scope['set' + key] = value => { state[key.toLowerCase()] = value; };
  return { state, load: runInNewContext(fetchSource + '\nfetchTrades;', scope) };
}

for (const status of [403, 429, 500]) {
  const app = mount(async () => ({ status, ok: false, json: async () => ({ error: 'Synthetic failure' }) }));
  await app.load();
  assert.equal(app.state.error, null);
  assert.equal(app.state.trades.length, 0);
  assert.equal(app.state.stats.totalPnl, 0);
  findings.push(`HTTP_${status}: failure replaced existing history with empty history and zero statistics`);
}

const malformed = mount(async () => ({ status: 200, ok: true, json: async () => ({}) }));
await malformed.load();
assert.equal(malformed.state.error, null);
assert.equal(malformed.state.trades.length, 0);
assert.equal(malformed.state.stats.totalPnl, 0);
findings.push('HTTP_200_INVALID: missing response fields accepted as empty history');

const pending = [];
const race = mount(() => new Promise(resolve => pending.push(resolve)));
const older = race.load();
const newer = race.load();
pending[1]({ status: 200, ok: true, json: async () => ({ trades: [{ id: 'newer' }], stats: zero }) });
await newer;
pending[0]({ status: 200, ok: true, json: async () => ({ trades: [{ id: 'older' }], stats: zero }) });
await older;
assert.equal(race.state.trades[0].id, 'older');
findings.push('RESPONSE_ORDER: older response overwrote newer history');

let requests = 0;
let successes = 0;
let formClosures = 0;
const openSource = form.slice(form.indexOf('  const handleOpenPosition ='), form.indexOf('\n  return ('));
const submit = runInNewContext(openSource + '\nhandleOpenPosition;', {
  pair: 'BTC/USDT', side: 'buy', quoteAmount: '1000', setOpening() {}, setOpenError() {},
  fetch: async () => { requests++; return { ok: true, status: 201, json: async () => ({}) }; },
  toast: { success() { successes++; } }, onClose() { formClosures++; }, onOpened() {},
});
await Promise.all([submit(), submit()]);
assert.equal(requests, 2);
assert.equal(successes, 2);
assert.equal(formClosures, 2);
findings.push('OPEN: concurrent handler calls sent twice; empty 201 response confirmed twice');

let closeMessage;
const closeSource = page.slice(page.indexOf('  const handleClosePosition ='), page.indexOf('\n  return (')).replace('(id: string)', '(id)');
const close = runInNewContext(closeSource + '\nhandleClosePosition;', {
  setClosingId() {}, fetchTrades() {},
  fetch: async () => ({ ok: true, status: 200, json: async () => ({}) }),
  toast: { success(message) { closeMessage = message; }, error(message) { closeMessage = message; } },
});
await close('synthetic-trade');
assert.equal(closeMessage, 'Position clôturée : +0.00$');
findings.push('CLOSE: empty 200 response confirmed a fabricated +0.00$ P&L');

const plainCalculator = stripTypeScriptTypes(calculator).replaceAll('export ', '');
const computeClose = runInNewContext(plainCalculator + '\ncomputePaperClose;', {});
const manual = computeClose({ side: 'buy', entryPrice: 100, exitPrice: 110, quantity: 1, quoteAmount: 100 });
assert.equal(manual.pnl, 9.9);
assert.equal(manual.fees, 0.1);
assert.equal(manual.pnl - manual.fees, 9.8);
findings.push('PNL_CONTRACT: manual close returns net 9.9 and separate fees 0.1; subtracting fees again produces 9.8');

console.log(JSON.stringify({
  kind: 'BASELINE_DEFECT_REPRODUCTION', node: process.version,
  base: '9cf7b1d5c349b2d8b1dc2da6463c01bdb217bded', sourceHashes,
  reproduced: findings.length, findings,
  limits: 'Synthetic handler bodies and pure calculator only. No React render, browser, API, DB, provider or corrected UI validation.',
}, null, 2));
