// Evidence only: bind affected runs and unchanged closures; never rerun tests here.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const root = fileURLToPath(new URL('../../../', import.meta.url));
const output = fileURLToPath(new URL('./', import.meta.url));
const base = 'audits/midas-t1-20261012/';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const git = (...args) => execFileSync('/usr/bin/git', args, { cwd: root, maxBuffer: 32 * 1024 * 1024 });
const read = file => JSON.parse(readFileSync(path.resolve(root, file)));
const digest = file => hash(readFileSync(path.resolve(root, file)));
const relevant = file => /^(src|tests|test|scripts|public|supabase|migrations|e2e|mobile)\//.test(file) || /^(package(-lock)?\.json|.*\.config\.[cm]?[jt]s|tsconfig\.json|next-env\.d\.ts|vercel\.json|\.github\/workflows\/playwright\.yml)$/.test(file);
const paths = [...new Set(git('ls-files', '--cached', '--others', '--exclude-standard', '-z').toString().split('\0'))]
  .filter(file => file && !file.split('/').some(part => part.startsWith('.env')) && relevant(file)).sort();
const inputs = Object.fromEntries(paths.map(file => [file, digest(file)]));
const head = git('rev-parse', 'HEAD').toString().trim();
if (process.argv[2] === 'postcommit') {
  const record = read(path.join(output, 'closure.json'));
  assert.deepEqual(inputs, record.inputs);
  for (const [file, expected] of Object.entries(record.inputs)) assert.equal(hash(git('show', head + ':' + file)), expected, file);
  assert.equal(digest('node_modules/.package-lock.json'), record.installedLockSha256);
  assert.equal(git('status', '--porcelain').toString().trim(), '');
  process.stdout.write(JSON.stringify({ sha: head, comparisons: paths.length, mismatches: [], provenance: 'COMMITTED_BLOB_IDENTITY_NOT_TEST_REEXECUTION' }) + '\n');
} else {
  assert.equal(head, '955363a50354d4d27c05aa47931aee14c9d570e7');
  const old = read(base + 'finalization-20261014/inputs-final.json');
  const changes = Object.keys(old.inputs).filter(file => old.inputs[file] !== inputs[file]);
  const expectedChanges = ['src/app/dashboard/agents/agents-ui.test.tsx', 'src/app/dashboard/agents/page.tsx', 'src/app/dashboard/backtesting/BacktestResults.tsx', 'src/app/forgot-password/page.tsx', 'src/components/shared/DisclaimerBanner.tsx'];
  assert.deepEqual(changes.sort(), expectedChanges.sort());
  const additions = paths.filter(file => !Object.hasOwn(old.inputs, file));
  assert.deepEqual(additions, ['e2e/auth-links-rsc.spec.ts', 'src/app/dashboard/backtesting/BacktestResults.test.tsx', 'src/app/forgot-password/page.test.tsx', 'src/components/shared/DisclaimerBanner.test.tsx']);
  const latest = label => base + 'integrated-gates/' + readdirSync(root + base + 'integrated-gates').filter(file => file.endsWith('-' + label + '.json')).sort().at(-1);
  const current = read(latest('typecheck'));
  let dependencyFiles = 0;
  for (const dependency of Object.values(current.dependencies)) for (const [file, expected] of dependency.files) {
    assert.equal(digest(path.join(dependency.directory, file)), expected, file); dependencyFiles++;
  }
  const unchanged = read(base + 'finalization-20261014/reuse-proof.json').results.filter(row => row.label !== 'react').map(row => {
    const original = read(row.proof);
    assert.equal(original.status, 0);
    assert.equal(original.node, process.version);
    assert.equal(original.installedLockSha256, current.installedLockSha256);
    assert.deepEqual(original.dependencies, current.dependencies);
    for (const [file, expected] of Object.entries(row.selected)) assert.equal(digest(file), expected, file);
    return { ...row, status: 'REUSED_NOT_RERUN_INPUT_CLOSURE_IDENTICAL' };
  });
  for (const file of ['2026-10-14T00-31-27-458Z-backend.json', '2026-10-14T00-35-15-034Z-postgres.json']) {
    const proof = base + 'finalization-20261014/' + file, record = read(proof);
    assert.equal(record.status, 0);
    const snapshot = read(path.join(path.dirname(proof), record.inputs));
    assert.equal(snapshot.installedLockSha256, current.installedLockSha256);
    const selected = Object.entries(snapshot.inputs).filter(([p]) => !p.endsWith('.tsx') && !p.startsWith('e2e/'));
    for (const [p, expected] of selected) assert.equal(digest(p), expected, p);
    unchanged.push({ label: record.gate, proof, proofSha256: digest(proof), command: record.command, comparisons: selected.length,
      status: 'REUSED_NOT_RERUN_INPUT_CLOSURE_IDENTICAL', scope: 'Backend integration and PostgreSQL runners do not load TSX or E2E. Only these presentation changes excluded; all other snapshotted inputs checked.' });
  }
  const niyamaPath = base + 'integrated-gates/2026-10-14T00-28-05-914Z-niyama.json', niyama = read(niyamaPath);
  const niyamaFiles = ['scripts/check-niyama-decisions.mjs', ...[...readFileSync(root + 'scripts/check-niyama-decisions.mjs', 'utf8').matchAll(/new URL\('\.\.\/([^']+)'/g)].map(match => match[1])];
  for (const file of niyamaFiles) assert.equal(digest(file), niyama.inputs[file] ?? old.inputs[file], file);
  assert.equal(niyama.status, 0);
  unchanged.push({ label: 'niyama', proof: niyamaPath, proofSha256: digest(niyamaPath), command: niyama.command, inputs: niyamaFiles, status: 'REUSED_NOT_RERUN_EXACT_SCRIPT_READS_IDENTICAL' });
  const affected = ['react', 'typecheck', 'lint', 'publicBuild'].map(label => {
    const proof = latest(label), record = read(proof);
    assert.equal(record.status, 0);
    assert.equal(record.installedLockSha256, current.installedLockSha256);
    assert.deepEqual(record.dependencies, current.dependencies);
    const outside = label === 'react' ? file => !file.startsWith('src/') : file => file === 'e2e/auth-links-rsc.spec.ts';
    const mismatch = Object.entries(record.inputs).filter(([file, expected]) => relevant(file) && digest(file) !== expected).map(([file]) => file);
    assert.deepEqual(mismatch.filter(file => !outside(file)), []);
    return { label, proof, proofSha256: digest(proof), command: record.command, status: 'PASS_PRECOMMIT_CONTENT_BOUND', differences: mismatch,
      review: 'Only subsequently corrected cookie-banner interaction in the new public E2E is outside React/production build; scoped lint and final typecheck cover that test.' };
  });
  const publicPath = path.join(output, readdirSync(output).filter(file => file.endsWith('-public-links.json')).sort().at(-1));
  const publicRecord = read(publicPath);
  assert.equal(publicRecord.status, 0);
  for (const [file, expected] of Object.entries(publicRecord.inputs)) assert.equal(digest(file), expected, file);
  affected.push({ label: 'publicAuthLinks', proof: path.relative(root, publicPath), proofSha256: digest(publicPath), command: publicRecord.command, status: '2_PASS_CHROME_WEBKIT_PUBLIC_ONLY_NOT_NATIVE_AUTH' });
  const report = { at: new Date().toISOString(), head, node: process.version, inputs, digest: hash(JSON.stringify(inputs)), installedLockSha256: current.installedLockSha256,
    dependencies: current.dependencies, dependencyFiles, changes, additions, affected, unchanged,
    limitations: ['T8 native authenticated RSC/R1/expiry pending', 'T7 V05/V06/V07 displayed acceptance pending', '955363a globally rejected, no global PASS carried', '492 historical public SKIP and one unit SKIP unchanged', 'No supplier, device, production or OSIRIS proof'] };
  writeFileSync(path.join(output, 'closure.json'), JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  process.stdout.write(JSON.stringify({ inputs: paths.length, digest: report.digest, dependencyFiles, changes, additions, affected: affected.length, reused: unchanged.length }) + '\n');
}
