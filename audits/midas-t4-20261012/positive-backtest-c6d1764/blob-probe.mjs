// Bounded offline source probe; no server/browser/DB/provider/order/email.
// Adapted from the existing T4 source-loader, but all product input is git-show
// from SUBJECT. Working product files and T1's assembly are never evaluated.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import vm from 'node:vm';
import { historicalFixtureResponse } from './history-response.mjs';
import { assertPositiveReply, assertHistory, assertReport, assertCsv, parseCsv, close } from './assertions.mjs';

const folder = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(folder, '../../..');
const SUBJECT = 'c6d17641ab3a8680028c93d9e83613cfe9a3ca65';
const require = createRequire(path.join(root, 'package.json'));
const ts = require('typescript');
const fixture = JSON.parse(readFileSync(path.join(folder, 'fixture.json')));
const expected = JSON.parse(readFileSync(path.join(folder, 'expected.json')));
assert.equal(fixture.subject_sha, SUBJECT); assert.equal(expected.subject_sha, SUBJECT);
const save = (name, value) => writeFileSync(path.join(folder, name), JSON.stringify(value, null, 2) + '\n');
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 2e6 });
assert.equal(git('rev-parse', `${SUBJECT}^{commit}`).trim(), SUBJECT);
const sources = new Map();
function blob(file) {
  assert(file.startsWith('src/') || file.startsWith('tests/'), 'Product blob allowlist');
  if (!sources.has(file)) {
    const text = git('show', `${SUBJECT}:${file}`);
    sources.set(file, { file, blob: git('rev-parse', `${SUBJECT}:${file}`).trim(),
      sha256: createHash('sha256').update(text).digest('hex'), text });
  }
  return sources.get(file).text;
}
class TestResponse extends Response {
  static json(body, options) {
    return new TestResponse(JSON.stringify(body), { ...options,
      headers: { 'Content-Type': 'application/json', ...options?.headers } });
  }
}
class FixedDate extends Date {
  constructor(...args) { super(...(args.length ? args : [fixture.report_as_of_ms])); }
  static now() { return fixture.report_as_of_ms; }
}
const checks = [], calls = [];
let variant = 'positive', paperRows = fixture.paper_net, dbError = false;
const database = {
  auth: { getUser: async () => ({ data: { user: { id: paperRows[0].user_id } }, error: null }) },
  from(table) {
    assert(['profiles', 'trades'].includes(table));
    const query = {
      select() { return this; }, eq() { return this; }, lte() { return this; }, order() { return this; },
      range(first, last) { assert.equal(first, 0); assert.equal(last, 249); return this; },
      single: async () => ({ data: { plan: 'pro', role: 'user' }, error: null }),
      abortSignal: async () => ({ data: dbError ? null : paperRows, error: dbError ? {} : null, count: paperRows.length }),
    };
    return query;
  },
};
const externalStubs = {
  'next/server': { NextResponse: TestResponse },
  'next/headers': { cookies: async () => ({ getAll: () => [] }) },
  '@supabase/ssr': { createServerClient: () => database },
  '@/lib/utils/rate-limiter': { checkRateLimit: async () => ({ allowed: true }) },
  '@/lib/trading/paper-manual': { executeManualPaperTrade() { throw new Error('NO EXECUTION IN T4 AUDIT'); } },
};
function loader() {
  const cache = new Map();
  const load = file => {
    file = path.posix.normalize(file);
    if (!file.endsWith('.ts')) file += '.ts';
    if (cache.has(file)) return cache.get(file);
    const output = ts.transpileModule(blob(file), { compilerOptions: { module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022 } }).outputText;
    const exports = {}; cache.set(file, exports);
    vm.runInThisContext('(function(exports,require,process,fetch,Date){' + output + '\n})', { filename: `${SUBJECT}:${file}` })(
      exports, key => {
        if (Object.hasOwn(externalStubs, key)) return externalStubs[key];
        if (key.startsWith('@/')) return load('src/' + key.slice(2));
        if (key.startsWith('.')) return load(path.posix.join(path.posix.dirname(file), key));
        assert(['zod', 'pdf-lib'].includes(key), `Unexpected external dependency: ${key}`);
        return require(key);
      }, { env: {} }, async (input, init) => {
        if (input === '/api/backtest/run') return load('src/app/api/backtest/run/route.ts').POST(
          new Request('https://audit.invalid/api/backtest/run', init));
        calls.push({ variant, url: String(input), method: init?.method ?? 'GET' });
        const response = historicalFixtureResponse(input, init, fixture, variant);
        if (!response) throw new Error('Unmatched outbound request denied');
        return response;
      }, FixedDate);
    return exports;
  };
  return load;
}
const load = loader();
const { requestBacktest } = load('src/lib/trading/backtest-client.ts');
const body = await requestBacktest(fixture.request);
assertPositiveReply(body, fixture, expected);
assert.equal(calls.length, 1);
save('actual-backtest.json', body);
checks.push('real DCA + real provider parser/transport + handler + client agree with Fraction oracle');

variant = 'timeout';
const timeout = await requestBacktest(fixture.request);
assert.equal(timeout.result.trades.length, 1); assert.equal(timeout.result.trades[0].exit_reason, 'timeout');
close(timeout.result.trades[0].exit_price, expected.timeout.exit_price, 'forced exit');
close(timeout.result.summary.total_pnl, expected.timeout.net_pnl, 'forced net');
close(timeout.result.summary.total_fees, expected.timeout.fees, 'forced fees');
close(timeout.result.equity_curve.at(-1).value, expected.timeout.final_equity, 'forced final equity');
checks.push('forced final liquidation variant includes both fees and adverse exit slippage');

const failures = [];
for (variant of ['missing', 'duplicate', 'invalid-ohlc', 'wrong-close-time', 'transport-error']) {
  const response = await load('src/app/api/backtest/run/route.ts').POST(new Request('https://audit.invalid/api/backtest/run', {
    method: 'POST', body: JSON.stringify(fixture.request) }));
  const rejected = await response.json();
  assert.equal(response.status, 503); assert.equal(rejected.code, 'HISTORY_INCOMPLETE');
  assert.equal(rejected.result, undefined); failures.push({ variant, status: response.status, body: rejected });
}
checks.push('five incomplete/invalid/transport variants reject with 503 and no result');
variant = 'positive';

// Observe, never replace, the real DCA analyze method. Two histories share only
// the 51 closed candles the first call is permitted to read. Every future OHLC
// and volume changes in the second history; entry must follow its new opening.
const { runBacktest } = load('src/lib/trading/backtest-engine.ts');
const { DCAStrategy } = load('src/lib/trading/strategies/dca.ts');
async function observed(candles) {
  const strategy = new DCAStrategy({ pair: 'BTC/USDT', timeframe: '4h', risk_per_trade: .02, allocated_capital: 10000 });
  const analyze = strategy.analyze.bind(strategy); const trace = [];
  strategy.analyze = async (prefix, indicators) => {
    assert(prefix.every(Object.isFrozen));
    assert.deepEqual(prefix, candles.slice(0, prefix.length));
    const signal = await analyze(prefix, indicators);
    trace.push({ count: prefix.length, last: prefix.at(-1).timestamp, signal });
    return signal;
  };
  return { result: await runBacktest(body.result.config, candles, strategy), trace };
}
const baseline = await observed(fixture.candles);
const altered = fixture.candles.map((c, i) => i <= 50 ? { ...c } : { ...c, open: 110, high: 111, low: 109, close: 110, volume: 5000 });
const future = await observed(altered);
assert.equal(baseline.trace[0].count, 51); assert.equal(future.trace[0].count, 51);
assert.deepEqual(baseline.trace[0], future.trace[0]);
for (const [key, value] of Object.entries(expected.first_signal)) assert.equal(baseline.trace[0].signal[key], value);
assert.equal(baseline.result.trades[0].entry_date, expected.trade.entry_date);
assert.equal(future.result.trades[0].entry_date, expected.trade.entry_date);
close(future.result.trades[0].entry_price, 110 * 1.0005, 'altered next open');
close(baseline.result.trades[0].entry_price, expected.numbers.entry_price, 'baseline next open');
checks.push('real first DCA signal invariant under complete future suffix change; next opening determines fill');

const reportModule = load('src/lib/trading/recorded-report.ts');
const reportQuery = new URLSearchParams({ from: fixture.weekly_period.period_start, to: fixture.weekly_period.period_end });
for (const basis of ['net', 'gross']) {
  paperRows = fixture[`paper_${basis}`];
  const history = await load('src/app/api/paper/trades/route.ts').GET(new Request('https://audit.invalid/api/paper/trades'));
  assert.equal(history.status, 200); const historyBody = await history.json(); assertHistory(historyBody, expected);
  const json = await load('src/app/api/export/report/route.ts').GET(new Request('https://audit.invalid/api/export/report?' + reportQuery));
  assert.equal(json.status, 200); const report = await json.json(); assertReport(report, expected);
  const csvReply = await load('src/app/api/export/trades/route.ts').GET(new Request('https://audit.invalid/api/export/trades?' + reportQuery));
  assert.equal(csvReply.status, 200); assert.equal(csvReply.headers.get('x-midas-currency'), 'USDT');
  const csv = await csvReply.text(); assertCsv(csv, fixture, expected, basis);
  save(`actual-paper-${basis}.json`, { history: historyBody, report });
  writeFileSync(path.join(folder, `actual-${basis}.csv`), csv);
}
paperRows = fixture.paper_net;
checks.push('same independently mapped position reconciles paper GET/JSON/CSV in gross and already-net alternatives');
const escaped = { ...paperRows[0], strategy: '=SUM(1,2)\n"audit"', exchange: '+audit' };
const cells = parseCsv(reportModule.recordedCsv([escaped], fixture.report_as_of_ms));
assert.equal(cells[1][3], '\'=SUM(1,2)\n"audit"'); assert.equal(cells[1][14], "'+audit");
checks.push('CSV quoting/newline round trip and spreadsheet formula neutralization');

const period = to => reportModule.recordedPeriod(new URLSearchParams({ from: fixture.request.startDate, to }), fixture.report_as_of_ms);
assert.equal(reportModule.selectRecordedPeriod(paperRows, period(fixture.request.endDate)).length, 0);
assert.equal(reportModule.selectRecordedPeriod(paperRows, period('2026-10-02')).length, 1);
const included = reportModule.recordedPeriod(new URLSearchParams({ from: fixture.request.endDate, to: fixture.report_as_of }), fixture.report_as_of_ms);
assert.equal(reportModule.selectRecordedPeriod(paperRows, included).length, 1);
checks.push('exact final close excluded by timestamp to, included by date-only to and inclusive from');
dbError = true;
const failedDb = await load('src/app/api/paper/trades/route.ts').GET(new Request('https://audit.invalid/api/paper/trades'));
const failedDbBody = await failedDb.json(); assert.equal(failedDb.status, 503); assert.equal(failedDbBody.stats, undefined);
assert.equal(failedDbBody.code, 'HISTORY_UNAVAILABLE'); dbError = false;
checks.push('DB error on same fixture gives 503 with no valid totals');

const { generateWeeklyReportPdf } = load('src/lib/reports/weekly-pdf.ts');
const pdf = await generateWeeklyReportPdf({ user_name: 'T4 SYNTHÉTIQUE 🧪 ' + 'nom-long-'.repeat(18) + ' MARQUEUR-FINAL-NOM-T4',
  user_email: 't4-synthetic@example.invalid', ...fixture.weekly_period, asOf: fixture.report_as_of_ms, trades: paperRows });
writeFileSync(path.join(folder, 'actual-weekly.pdf'), pdf);
checks.push('actual weekly PDF generator executed on independent net record; text/render checks separate');

// Hash the integration seams too, without evaluating UI or mutable configuration.
for (const file of ['src/app/dashboard/backtesting/page.tsx', 'src/app/dashboard/backtesting/BacktestResults.tsx',
  'src/app/dashboard/backtesting/constants.ts', 'src/app/dashboard/paper/paper-view.ts', 'src/components/ui/Select.tsx',
  'src/middleware.ts', 'src/app/api/cron/weekly-pdf-report/route.ts', 'tests/midasquota/build-guard.cjs',
  'tests/authenticated/run-local.mjs', 'tests/authenticated/browser-acceptance.mjs']) blob(file);
save('source-manifest.json', { subject_sha: SUBJECT, sources: [...sources.values()].map(({ text, ...identity }) => identity) });
save('probe-result.json', { subject_sha: SUBJECT, node: process.version, typescript: ts.version,
  zod: require('zod/package.json').version, pdf_lib: require('pdf-lib/package.json').version,
  scope: 'offline committed-source probe; external HTTP/auth/DB/rate boundaries simulated; no E2E browser proof',
  checks, failures, dbFailure: { status: failedDb.status, body: failedDbBody }, calls,
  causalTrace: { baseline: baseline.trace, altered: future.trace },
  timeout: { trade: timeout.result.trades[0], finalEquity: timeout.result.equity_curve.at(-1) } });
console.log(JSON.stringify({ subject_sha: SUBJECT, checks: checks.length, sources: sources.size,
  net: body.result.summary.total_pnl, fees: body.result.summary.total_fees, scope: 'OFFLINE_SOURCE_PROBE_PASS' }, null, 2));
