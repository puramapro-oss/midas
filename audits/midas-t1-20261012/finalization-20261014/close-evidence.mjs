// Evidence closure only. Explicit sources, no environment files or database data.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, readdirSync, mkdirSync, copyFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const root = fileURLToPath(new URL('../../../', import.meta.url));
const out = fileURLToPath(new URL('./', import.meta.url));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const read = file => JSON.parse(readFileSync(path.resolve(root, file)));
const save = (file, data) => writeFileSync(path.join(out, file), JSON.stringify(data, null, 2) + '\n', { flag: 'wx' });
const git = (cwd, ...args) => execFileSync('/usr/bin/git', args, { cwd, maxBuffer: 64 * 1024 * 1024 });
const relevant = file => /^(src|tests|test|scripts|public|supabase|migrations|e2e|mobile)\//.test(file) || /^(package(-lock)?\.json|.*\.config\.[cm]?[jt]s|tsconfig\.json|next-env\.d\.ts|vercel\.json|\.github\/workflows\/playwright\.yml)$/.test(file);
const identity = (inputs, allow = []) => {
  const selected = Object.entries(inputs).filter(([file]) => relevant(file));
  const mismatches = selected.filter(([file, hash]) => !existsSync(path.join(root, file)) || sha(readFileSync(path.join(root, file))) !== hash).map(([file]) => file);
  assert.deepEqual(mismatches.filter(file => !allow.includes(file)), []);
  return { comparisons: selected.length, mismatches, reviewedAllowed: allow };
};
const pgSource = '/private/tmp/midasquota-t1-final-1VnZZI';
const pgDestination = path.join(out, 'postgres-final');
if (!existsSync(pgDestination)) mkdirSync(pgDestination);
const pgFiles = readdirSync(pgSource).filter(file => file === 'report.json' || file.endsWith('.log'));
const pgHashes = {};
for (const file of pgFiles) {
  const bytes = readFileSync(path.join(pgSource, file));
  assert.doesNotMatch(bytes.toString(), /eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/);
  const target = path.join(pgDestination, file);
  if (existsSync(target)) assert.equal(sha(readFileSync(target)), sha(bytes));
  else copyFileSync(path.join(pgSource, file), target);
  pgHashes[file] = sha(bytes);
}
const pg = read(path.join(pgSource, 'report.json'));
assert.equal(pg.passed, true); assert.equal(pg.stopped, true);
const pgReceipt = { source: pgSource, files: pgHashes, passed: pg.passed, stopped: pg.stopped };
if (existsSync(path.join(out, 'postgres-receipt.json'))) assert.deepEqual(read(path.join(out, 'postgres-receipt.json')), pgReceipt);
else save('postgres-receipt.json', pgReceipt);
const broadPath = path.join(out, 'midas-auth-local-GDu7fT/report.json');
const focusedPath = path.join(out, 'midas-auth-local-ghgcwO/report.json');
const broad = read(broadPath), focused = read(focusedPath);
assert.equal(broad.passed, false); assert.equal(focused.passed, true);
const broadIdentity = identity(broad.inputs, ['tests/authenticated/README.md', 'tests/authenticated/paper-identity.mjs', 'tests/authenticated/paper-runtime.mjs']);
const focusedIdentity = identity(focused.inputs);
const runtime = [];
for (let index = 0; index < broad.projects.length; index++) {
  const p = broad.projects[index], f = focused.projects[index];
  assert.equal(p.critical.passed, true);
  assert.deepEqual(p.pageErrors, []); assert.deepEqual(f.pageErrors, []);
  assert.deepEqual(p.externalRequests, []); assert.deepEqual(f.externalRequests, []);
  assert.equal(p.bt03.state, 'PASS'); assert.equal(p.bt04.state, 'PASS');
  assert.ok(p.security.checks.every(check => check.status === 'PASS'));
  const pm04 = p.paperFaults.cases.filter(c => c.id.startsWith('PM04_')).map(c => c.id);
  const rerun = f.paperFaults.cases.map(c => c.id);
  assert.equal(pm04.length, 18); assert.equal(rerun.length, 7);
  assert.equal(new Set([...pm04, ...rerun]).size, 25);
  const warm = p.samples.slice(1).sort((a, b) => a - b);
  runtime.push({ name: p.name, sourceGlobalStatus: 'BROAD_REPORT_FAILED_HARNESS_TIMEOUT_NOT_RENAMED_PASS',
    critical: p.critical.checks, bt03: p.bt03.state, bt03Cases: p.bt03.cases.length, bt04: p.bt04.state,
    security: p.security.checks.map(({ id, status }) => ({ id, status })), clientBuild: p.security.clientBuild,
    pm04Reused: pm04, focusedPassed: rerun, pageErrors: p.pageErrors, focusedPageErrors: f.pageErrors,
    layout: p.paperLayout, loginNavigation: p.loginNavigation ?? 'NOT_REACHED_REQUIRES_T8',
    navigation: { scope: 'same-process navigation after login, HTTP cache disabled, not cold-start or device proof',
      samples: p.samples, firstMs: p.samples[0], n: warm.length, p50: warm[Math.ceil(warm.length * .5) - 1],
      p95: warm[Math.ceil(warm.length * .95) - 1], p99: warm[Math.ceil(warm.length * .99) - 1] } });
}
const gates = [
  'integrated-gates/2026-10-14T00-18-01-689Z-react.json',
  'integrated-gates/2026-10-14T00-21-56-672Z-lint.json',
  'integrated-gates/2026-10-14T00-22-33-874Z-typecheck.json',
  'integrated-gates/2026-10-14T00-35-41-698Z-publicBuild.json',
  'integrated-gates/2026-10-14T00-36-23-310Z-publicE2E.json',
  'finalization-20261014/2026-10-14T00-31-27-458Z-backend.json',
  'finalization-20261014/2026-10-14T00-35-15-034Z-postgres.json',
].map(file => {
  const full = 'audits/midas-t1-20261012/' + file, r = read(full);
  assert.equal(r.status, 0);
  const inputs = typeof r.inputs === 'string' ? read(path.join(path.dirname(full), r.inputs)).inputs : r.inputs;
  return { file: full, sha256: sha(readFileSync(path.join(root, full))), command: r.command, status: r.status,
    identity: identity(inputs, r.label === 'react' ? ['tests/authenticated/paper-identity.mjs'] : []),
    review: r.label === 'react' ? 'Browser-only paper-identity is outside Vitest src/**/*.test.tsx closure; reuse-proof also verifies all 896 React inputs exactly.' : undefined };
});
const reused = read(path.join(out, 'reuse-proof.json')).results.map(r => {
  for (const [file, hash] of Object.entries(r.selected)) assert.equal(sha(readFileSync(path.join(root, file))), hash, file);
  return { label: r.label, proof: r.proof, comparisons: Object.keys(r.selected).length, status: r.status };
});
const baseline = read(path.join(out, 'receipt.json')).ownersBefore;
const owners = Object.entries(baseline).map(([name, old]) => {
  const cwd = path.resolve(root, '../midas-' + name + '-20261012');
  const head = git(cwd, 'rev-parse', 'HEAD').toString().trim();
  const staged = sha(git(cwd, 'diff', '--cached', '--binary', '--full-index'));
  const unstaged = sha(git(cwd, 'diff', '--binary', '--full-index'));
  return { role: name.slice(0, 2).toUpperCase(), path: cwd, head,
    branch: git(cwd, 'branch', '--show-current').toString().trim(),
    gitDir: git(cwd, 'rev-parse', '--absolute-git-dir').toString().trim(),
    commonDir: git(cwd, 'rev-parse', '--git-common-dir').toString().trim(),
    statusEntries: git(cwd, 'status', '--porcelain').toString().trim().split('\n').filter(Boolean).length,
    stagedSha256: staged, unstagedSha256: unstaged, originalStagedUnchanged: staged === old.stagedSha256,
    originalUnstagedUnchanged: unstaged === old.unstagedSha256 };
});
assert.ok(owners.every(owner => owner.originalStagedUnchanged && owner.originalUnstagedUnchanged));
save('closure-proof.json', { at: new Date().toISOString(), provenance: 'PRECOMMIT_INPUT_IDENTITY_NOT_INDEPENDENT_ACCEPTANCE',
  broad: { source: path.relative(root, broadPath), sha256: sha(readFileSync(broadPath)), identity: broadIdentity,
    review: 'Only PM05 fetch-binding/clock and README changed. The 18 PM04, critical, BT and security paths are unchanged; affected PM05 and rollback cases rerun on both engines. New TSX warning test covered by current React gate.' },
  focused: { source: path.relative(root, focusedPath), sha256: sha(readFileSync(focusedPath)), identity: focusedIdentity },
  runtime, gates, reused, owners, limitations: ['No T8 independent ACK', 'SEC-C1 marked clean-SHA build pending',
    'WebKit register/forgot after authenticated sequence pending', 'T7 displayed visual and native zoom pending',
    '492 public skipped remain skipped; one Node test skipped', 'No provider or production validation'] });
console.log(JSON.stringify({ gates: gates.length, reused: reused.length, runtime: runtime.map(p => ({ name: p.name, pm04: p.pm04Reused.length, targeted: p.focusedPassed.length })), ownersPreserved: owners.length }));
