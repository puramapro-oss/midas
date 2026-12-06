// T5 isolated proof. Loads only committed source and synthetic credentials.
// No dotenv, provider request, build, database, or product-tree mutation.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, symlinkSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import vm from 'node:vm';

const out = dirname(fileURLToPath(import.meta.url));
const repo = '/Users/matissdornier/purama/midas/.worktrees/midas-t1-integration-20261012';
const require = createRequire(join(repo, 'package.json'));
const ts = require('typescript');
const manifest = JSON.parse(readFileSync(join(out, 'source-manifest.json'), 'utf8'));
const base = manifest.base;
const env = { PATH: '/usr/bin:/bin' };
const sha = data => createHash('sha256').update(data).digest('hex');
const sourceCache = new Map();
const source = path => {
  if (!sourceCache.has(path)) sourceCache.set(path, execFileSync('/usr/bin/git', ['-C', repo, 'show', `${base}:${path}`], { env }));
  return sourceCache.get(path);
};
const scratch = mkdtempSync('/private/tmp/midas-t5-whale-proof-');
const write = (path, data) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, data); };
const report = { base, timestamp: new Date().toISOString(), node: process.version, platform: process.platform,
  arch: process.arch, typescript: ts.version, environment: 'env -i PATH=/usr/bin:/bin; synthetic VM and HTTP fixtures',
  scratch, provider_live: false, real_secrets_loaded: false, candidate_modified: false, sources: {}, checks: [] };
const modules = ['whale-alert', 'provider-validation', 'read-transport', 'coinpaprika', 'dune', 'newsapi',
  'google-trends', 'reddit', 'youtube', 'coinmarketcal', 'legacy-readers-boundary.test'];
for (const name of modules) {
  const path = `src/lib/data/${name}.ts`; const data = source(path);
  report.sources[path] = sha(data); write(join(scratch, path), data);
}
for (const path of ['test/register-test-loader.mjs', 'eslint.config.mjs']) {
  const data = source(path); report.sources[path] = sha(data); write(join(scratch, path), data);
}
// Resolution placeholder only: the existing test must replace it via node:test.
write(join(scratch, 'src/lib/cache/upstash.ts'), 'export async function cacheGetOrSet<T>(_key: string, _load: (signal: AbortSignal) => Promise<T>, _ttlSeconds: number): Promise<T> { throw Error("Cache mock not installed"); }\n');
write(join(scratch, 'package.json'), '{"type":"module"}\n');
write(join(scratch, 'deny-network.mjs'), 'globalThis.fetch = async () => { throw Error("Unmocked fetch is forbidden"); };\n');
symlinkSync(join(repo, 'node_modules'), join(scratch, 'node_modules'));
const patch = join(out, 'whale-guard.patch');
assert.equal(sha(readFileSync(patch)), manifest.patch_sha256);
for (const [path, record] of Object.entries(manifest.paths)) assert.equal(report.sources[path], record.base_sha256);
execFileSync('/usr/bin/git', ['apply', '--check', patch], { cwd: scratch, env });
execFileSync('/usr/bin/git', ['apply', patch], { cwd: scratch, env });
for (const [path, record] of Object.entries(manifest.paths)) assert.equal(sha(readFileSync(join(scratch, path))), record.patched_sha256);
report.checks.push({ name: 'patch applies to exact committed blobs', pass: true });

function loadWhale(text, credential) {
  const counts = { credential_reads: 0, fetch_calls: 0 };
  const exportsByName = new Map();
  const controlledEnv = new Proxy({}, { get(_target, key) {
    if (key !== 'WHALE_ALERT_API_KEY') throw Error('Unexpected environment access');
    counts.credential_reads++; return credential;
  } });
  const context = vm.createContext({ URL, Response, AbortController, setTimeout, clearTimeout, structuredClone,
    process: { env: controlledEnv }, fetch: async () => {
      counts.fetch_calls++;
      return Response.json({ result: 'success', count: 0, cursor: '', transactions: [] });
    } });
  function load(name) {
    if (exportsByName.has(name)) return exportsByName.get(name);
    const code = name === 'whale-alert' ? text : source(`src/lib/data/${name}.ts`).toString();
    const result = ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } });
    const record = { exports: {} }; exportsByName.set(name, record.exports);
    const localRequire = specifier => {
      const match = /^\.\/(provider-validation|read-transport)(?:\.ts)?$/.exec(specifier);
      if (!match) throw Error('Unapproved VM import');
      return load(match[1]);
    };
    const fn = vm.runInContext(`(function(require, module, exports) { ${result.outputText}\n})`, context);
    fn(localRequire, record, record.exports); return record.exports;
  }
  return { api: load('whale-alert'), errorClass: load('provider-validation').ProviderReadError, counts };
}
const before = source('src/lib/data/whale-alert.ts').toString();
const after = readFileSync(join(scratch, 'src/lib/data/whale-alert.ts'), 'utf8');
const red = loadWhale(before, 'synthetic-whale-fixture');
const oldResult = await red.api.getRecentTransactions();
assert.deepEqual(JSON.parse(JSON.stringify(oldResult)), []);
assert.equal(red.counts.credential_reads, 1); assert.equal(red.counts.fetch_calls, 1);
let redRejectedByOracle = false;
try { assert.equal(red.counts.fetch_calls, 0); } catch { redRejectedByOracle = true; }
assert.equal(redRejectedByOracle, true);
report.red = { expected_guard_oracle_failure: true, original_returned_empty_success: true, ...red.counts,
  note: 'Controlled HTTP response only; no provider contact' };

let refused = 0;
for (const [label, credential] of [['absent', undefined], ['empty', ''], ['placeholder', 'YOUR_API_KEY'], ['synthetic', 'synthetic-whale-fixture']]) {
  const test = loadWhale(after, credential);
  assert.equal(test.counts.credential_reads, 0);
  for (const threshold of [undefined, 0, 250_000]) {
    await assert.rejects(test.api.getRecentTransactions(threshold), error => {
      assert(error instanceof test.errorClass);
      assert.equal(error.message, 'Provider read failed: contract_not_requalified');
      assert.equal(error.state, 'failed'); assert.equal(error.status, 0);
      assert.equal(JSON.stringify(error.phases), '["failed"]');
      assert.equal(error.retryAfterMs, undefined); return true;
    }); refused++;
  }
  assert.equal(test.counts.credential_reads, 0); assert.equal(test.counts.fetch_calls, 0);
  report.checks.push({ name: `guard ${label}, default/zero/custom threshold`, pass: true, ...test.counts });
}
const concurrent = loadWhale(after, 'synthetic-whale-fixture');
const settled = await Promise.allSettled(Array.from({ length: 32 }, () => concurrent.api.getRecentTransactions()));
assert(settled.every(result => result.status === 'rejected' && result.reason.message === 'Provider read failed: contract_not_requalified'));
assert.equal(concurrent.counts.credential_reads, 0); assert.equal(concurrent.counts.fetch_calls, 0);
for (const invalid of [-1, NaN, Infinity]) await assert.rejects(concurrent.api.getRecentTransactions(invalid), /Invalid provider number/);
report.checks.push({ name: '32 concurrent reads refuse; invalid thresholds preserve validation', pass: true, ...concurrent.counts });
report.guarded_read_cases = refused + settled.length;

const args = ['--experimental-strip-types', '--experimental-test-module-mocks', '--import', './deny-network.mjs',
  '--import', './test/register-test-loader.mjs', '--test', '--test-concurrency=1', '--test-reporter=tap',
  'src/lib/data/legacy-readers-boundary.test.ts'];
const tests = spawnSync(process.execPath, args, { cwd: scratch, env, encoding: 'utf8', timeout: 30000 });
writeFileSync(join(out, 'targeted-test.tap'), `${tests.stdout ?? ''}${tests.stderr ?? ''}`);
report.checks.push({ name: 'affected adjacent legacy test file under HTTP/cache mocks', command: [process.execPath, ...args], exit_code: tests.status,
  counts: Object.fromEntries(['tests', 'pass', 'fail', 'skipped'].map(key => [key, Number(tests.stdout?.match(new RegExp(`# ${key} ([0-9]+)`))?.[1] ?? -1)])) });

const options = { target: ts.ScriptTarget.ES2017, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler,
  lib: ['lib.dom.d.ts', 'lib.dom.iterable.d.ts', 'lib.esnext.d.ts'],
  strict: true, noEmit: true, skipLibCheck: true, allowImportingTsExtensions: true, esModuleInterop: true,
  baseUrl: scratch, paths: { '@/*': ['src/*'] }, typeRoots: [join(repo, 'node_modules/@types')], types: ['node'] };
const program = ts.createProgram(Object.keys(manifest.paths).map(path => join(scratch, path)), options);
const diagnostics = ts.getPreEmitDiagnostics(program);
report.typecheck = diagnostics.map(d => ({ code: d.code, file: d.file?.fileName.replace(scratch, '<scratch>'), message: ts.flattenDiagnosticMessageText(d.messageText, '\n') }));
report.checks.push({ name: 'focused TypeScript program: changed files and imported data modules', pass: diagnostics.length === 0 });
const { ESLint } = require('eslint');
const lint = new ESLint({ cwd: scratch, overrideConfigFile: join(scratch, 'eslint.config.mjs') });
const lintResults = await lint.lintFiles(Object.keys(manifest.paths).map(path => join(scratch, path)));
report.lint = lintResults.map(r => ({ file: r.filePath.replace(scratch, '<scratch>'), errors: r.errorCount, warnings: r.warningCount,
  messages: r.messages.map(m => ({ rule: m.ruleId, line: m.line, message: m.message })) }));
report.checks.push({ name: 'focused lint, committed config with existing local dependencies', pass: lintResults.every(r => r.errorCount === 0) });
report.dependencies = Object.fromEntries(['typescript', 'eslint', '@types/node', 'eslint-config-next', '@purama/eslint-config'].map(name => {
  const path = join(repo, 'node_modules', name, 'package.json'); return [name, { manifest: path, sha256: sha(readFileSync(path)) }];
}));
report.duration_scope = 'Light isolated proof only; no application build or integrated provider qualification';
report.pass = report.checks.every(check => check.pass !== false && (check.exit_code === undefined || check.exit_code === 0));
writeFileSync(join(out, 'proof.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ pass: report.pass, guarded_read_cases: report.guarded_read_cases, checks: report.checks, typecheck: report.typecheck, lint: report.lint, scratch }, null, 2));
if (!report.pass) process.exitCode = 1;
