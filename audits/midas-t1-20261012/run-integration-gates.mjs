// T1 evidence runner. Sequential, credential-free, no provider/DB or build is
// implicitly launched. Heavy gates need their separate exclusive reservation.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, readdirSync, statSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const root = fileURLToPath(new URL('../../', import.meta.url));
const output = path.join(root, 'audits/midas-t1-20261012/integrated-gates');
const env = { PATH: path.dirname(process.execPath) + ':/usr/bin:/bin', NEXT_TELEMETRY_DISABLED: '1' };
const git = (...args) => spawnSync('/usr/bin/git', args, { cwd: root, env, encoding: 'utf8' });
const tracked = git('ls-files', '-z').stdout.split('\0').filter(Boolean);
const extra = git('ls-files', '--others', '--exclude-standard', '-z').stdout.split('\0').filter(Boolean);
const files = [...new Set([...tracked, ...extra])].filter(file => !file.split('/').some(p => p.startsWith('.env')) &&
  (/^(src|test|tests|scripts|public|supabase\/migrations|migrations|e2e)\//.test(file) || /^(package(-lock)?\.json|.*\.config\.[cm]?[jt]s|tsconfig\.json|next-env\.d\.ts|\.github\/workflows\/playwright\.yml)$/.test(file) ||
  /^audits\/.*\.(mjs|cjs)$/.test(file))).sort();
const hash = data => createHash('sha256').update(data).digest('hex');
const inputs = Object.fromEntries(files.map(file => [file, hash(readFileSync(path.join(root, file)))]));
const dependencies = {};
for (const name of ['purama-antifraud', 'purama-entraide', 'purama-retention', 'eslint-config-purama']) {
  const directory = path.resolve(root, '../packages', name);
  const rows = [];
  function walk(dir, prefix = '') {
    for (const item of readdirSync(dir).sort()) {
      if (item.startsWith('.env') || ['node_modules', '.git', '.next', 'coverage', 'dist'].includes(item)) continue;
      const absolute = path.join(dir, item), relative = prefix + item;
      if (statSync(absolute).isDirectory()) walk(absolute, relative + '/');
      else rows.push([relative, hash(readFileSync(absolute))]);
    }
  }
  walk(directory); dependencies[name] = { directory, provenance: 'LOCAL_SOURCE_HASH_ONLY_NOT_IMMUTABLE_RELEASE', sha256: hash(JSON.stringify(rows)), files: rows };
}
const manifest = { observedHead: git('rev-parse', 'HEAD').stdout.trim(), node: process.version, sourceDigest: hash(JSON.stringify(inputs)), inputs, dependencies,
  installedLockSha256: hash(readFileSync(path.join(root, 'node_modules/.package-lock.json'))) };
mkdirSync(output, { recursive: true });
const units = files.filter(file => file.startsWith('src/') && file.endsWith('.test.ts'));
const nodeTests = ['--experimental-strip-types', '--experimental-test-module-mocks', '--import', './test/register-test-loader.mjs', '--test', '--test-concurrency=1', '--test-reporter=tap'];
const commands = {
  lint: ['node_modules/eslint/bin/eslint.js'],
  typecheck: ['node_modules/typescript/bin/tsc', '--noEmit', '--incremental', 'false'],
  unit: [...nodeTests, ...units],
  react: ['node_modules/vitest/vitest.mjs', 'run', '--maxWorkers=1'],
  paper: ['--experimental-test-module-mocks', '--test', '--test-concurrency=1', '--test-reporter=tap', ...files.filter(file => /^tests\/paper\/.*\.test\.mjs$/.test(file))],
  quota: [...nodeTests, 'tests/midasquota/execution.test.mjs', 'tests/midasquota/legacy-quota.test.mjs', 'tests/midasquota/local-runtime.test.mjs'],
  niyama: ['scripts/check-niyama-decisions.mjs'],
  historical: ['--test', '--test-concurrency=1', '--test-reporter=tap', 'tests/r3-fault-market-prices.spec.cjs', 'tests/cron-prime-tranches-atomic-claim.spec.cjs'],
  serviceWorker: ['--test', '--test-concurrency=1', '--test-reporter=tap', 'public/sw.test.cjs'],
  authFixtures: ['--test', '--test-concurrency=1', '--test-reporter=tap', 'tests/authenticated/guard.test.mjs', 'tests/authenticated/market-fixture.test.mjs'],
  publicBuild: ['tests/midasquota/local-runtime.mjs', 'build'],
  publicE2E: ['node_modules/@playwright/test/cli.js', 'test', '--reporter=dot,json'],
};
const label = process.argv[2];
if (!Object.hasOwn(commands, label)) throw new Error('Choose one explicit gate: ' + Object.keys(commands).join(', '));
const startedAt = new Date().toISOString();
const stamp = startedAt.replaceAll(/[:.]/g, '-');
if (label === 'publicE2E') {
  env.PLAYWRIGHT_BROWSERS_PATH = '/private/tmp/midas-t1-node24-20261012.NRxe8k/playwright-browsers';
  env.PLAYWRIGHT_JSON_OUTPUT_FILE = path.join(output, stamp + '-public-results.json');
}
const run = spawnSync(process.execPath, commands[label], { cwd: root, env, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, timeout: label === 'publicE2E' ? 900_000 : 240_000 });
const record = { label, startedAt, finishedAt: new Date().toISOString(), command: [process.execPath, ...commands[label]], status: run.status, signal: run.signal, error: run.error?.message ?? null, ...manifest };
writeFileSync(path.join(output, `${stamp}-${label}.log`), (run.stdout ?? '') + '\nSTDERR\n' + (run.stderr ?? ''));
writeFileSync(path.join(output, `${stamp}-${label}.json`), JSON.stringify(record, null, 2) + '\n');
console.log(JSON.stringify({ label, status: run.status, signal: run.signal, sourceDigest: manifest.sourceDigest, evidence: `${stamp}-${label}` }));
console.log((run.stdout ?? '').slice(-1800));
console.error((run.stderr ?? '').slice(-1200));
process.exitCode = run.status ?? 1;
