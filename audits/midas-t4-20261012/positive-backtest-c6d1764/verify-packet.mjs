// Fast evidence/adapter check; does not rerun a server, engine, DB or PDF creation.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import vm from 'node:vm';
import { historicalFixtureResponse } from './history-response.mjs';
import { assertPositiveReply, assertHistory, assertReport, assertCsv, assertPdfText } from './assertions.mjs';

const folder = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(folder, '../../..');
const require = createRequire(path.join(root, 'package.json'));
const text = name => readFileSync(path.join(folder, name), 'utf8');
const json = name => JSON.parse(text(name));
const fixture = json('fixture.json'), expected = json('expected.json'), actual = json('actual-backtest.json');
const evidence = json('probe-result.json'), manifest = json('source-manifest.json');
assertPositiveReply(actual, fixture, expected);
for (const basis of ['net', 'gross']) {
  const paper = json(`actual-paper-${basis}.json`);
  assertHistory(paper.history, expected); assertReport(paper.report, expected);
  assertCsv(text(`actual-${basis}.csv`), fixture, expected, basis);
}
assertPdfText(text('actual-weekly.txt'), expected);

const url = evidence.calls[0].url;
for (const input of [url, new URL(url), new Request(url)]) {
  assert.deepEqual(await historicalFixtureResponse(input, {}, fixture).json(), fixture.binance_klines);
}
assert.throws(() => historicalFixtureResponse(new Request(url, { method: 'POST' }), undefined, fixture));
assert.throws(() => historicalFixtureResponse(url, { method: 'POST' }, fixture));
assert.throws(() => historicalFixtureResponse(url + '&symbol=ETHUSDT', {}, fixture));
assert.throws(() => historicalFixtureResponse(url.replace('limit=180', 'limit=179'), {}, fixture));
assert.equal(historicalFixtureResponse('https://example.invalid/other', {}, fixture), null);

// Read committed formatter/period helpers only. No React render is claimed.
const ts = require('typescript');
class FixedDate extends Date {
  constructor(...args) { super(...(args.length ? args : [fixture.browser_clock])); }
  static now() { return Date.parse(fixture.browser_clock); }
}
function helpers(file) {
  const source = execFileSync('git', ['show', `${fixture.subject_sha}:${file}`], { cwd: root, encoding: 'utf8' });
  assert.equal(createHash('sha256').update(source).digest('hex'), manifest.sources.find(x => x.file === file).sha256);
  const exports = {};
  const output = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022 } }).outputText;
  vm.runInThisContext('(function(exports,require,Date){' + output + '\n})')(exports,
    name => { assert.equal(name, 'zod'); return require(name); }, FixedDate);
  return exports;
}
const { formatPaperNumber, parsePaperSnapshot } = helpers('src/app/dashboard/paper/paper-view.ts');
const { periodToDates, formatHoldingTime } = helpers('src/app/dashboard/backtesting/constants.ts');
assert.deepEqual(periodToDates('1m'), { startDate: fixture.request.startDate, endDate: fixture.request.endDate });
const summary = actual.result.summary;
assert.equal(formatPaperNumber(summary.total_pnl, true) + ' USDT', expected.display.net);
assert.equal(formatPaperNumber(summary.total_pnl_pct, true) + ' %', expected.display.percentage);
assert.equal(formatPaperNumber(summary.total_fees) + ' USDT', expected.display.fees);
assert.equal(formatPaperNumber(summary.sharpe_ratio), expected.display.sharpe);
assert.equal(formatPaperNumber(summary.win_rate) + ' %', expected.display.win_rate);
assert.equal(formatHoldingTime(summary.avg_holding_time_hours), expected.display.holding);
for (const basis of ['net', 'gross']) parsePaperSnapshot(json(`actual-paper-${basis}.json`).history, 0, 50);
execFileSync(process.execPath, ['--check', path.join(folder, 'browser-recipe.mjs')]);
const result = {
  subject_sha: fixture.subject_sha, checked_at_utc: new Date().toISOString(), status: 'PACKET_CONSISTENCY_PASS',
  checks: ['saved runtime evidence vs independent oracle and PDF tokens',
    'server fixture accepts exact string/URL/Request GET and rejects methods/query drift',
    'committed paper formatter/parser and period helpers match the prepared browser expectations',
    'browser-recipe syntax only; browser execution NOT RUN'],
  source_probe_repeated: false, pdf_regenerated: false,
  delta: 'Request-method guard checked separately; PDF NaN assertion corrected to whole tokens. Product source probe unchanged.',
};
writeFileSync(path.join(folder, 'verification-result.json'), JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify(result, null, 2));
