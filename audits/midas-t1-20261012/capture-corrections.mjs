// T1 evidence only: explicit input allowlist; never read environment files or DB data.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, existsSync, copyFileSync, readdirSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../../', import.meta.url));
const output = path.join(root, 'audits/midas-t1-20261012/corrections-20261013');
mkdirSync(output, { recursive: true });
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const git = (cwd, ...args) => execFileSync('/usr/bin/git', args, { cwd, maxBuffer: 32 * 1024 * 1024 });
const text = bytes => bytes.toString('utf8').trim();
const write = (name, value) => writeFileSync(path.join(output, name), JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
const [mode, argument] = process.argv.slice(2);
if (mode === 'snapshot') {
  assert.match(argument, /^(before|after)$/);
  const paths = [...new Set([...git(root, 'ls-files', '-z').toString().split('\0'), ...git(root, 'ls-files', '--others', '--exclude-standard', '-z').toString().split('\0')])]
    .filter(file => file && !file.split('/').some(part => part.startsWith('.env')) &&
      (/^(src|tests|test|scripts|public|supabase\/migrations|migrations|e2e)\//.test(file) || /^(package(-lock)?\.json|.*\.config\.[cm]?[jt]s|tsconfig\.json|next-env\.d\.ts|\.github\/workflows\/playwright\.yml)$/.test(file))).sort();
  const inputs = Object.fromEntries(paths.map(file => [file, hash(readFileSync(path.join(root, file)))]));
  const old = JSON.parse(readFileSync(path.join(root, 'audits/midas-t1-20261012/authenticated-final/owners-before.json')));
  const owners = old.owners.map(({ role, path: cwd }) => ({ role, path: cwd,
    branch: text(git(cwd, 'branch', '--show-current')), head: text(git(cwd, 'rev-parse', 'HEAD')),
    gitDir: text(git(cwd, 'rev-parse', '--absolute-git-dir')), commonDir: text(git(cwd, 'rev-parse', '--git-common-dir')),
    statusCount: text(git(cwd, 'status', '--porcelain')).split('\n').filter(Boolean).length,
    headDiffSha256: hash(git(cwd, 'diff', 'HEAD', '--binary')), indexDiffSha256: hash(git(cwd, 'diff', '--cached', '--binary')),
    handoffSha256: hash(readFileSync(`/Users/matissdornier/purama/.coord/handoffs/MIDAS-T1-20261012/${role}.md`)),
    packages: ['purama-antifraud', 'purama-entraide', 'purama-retention', 'eslint-config-purama'].map(name => realpathSync(path.join(cwd, '../packages', name))) }));
  write(`inputs-${argument}.json`, { at: new Date().toISOString(), head: text(git(root, 'rev-parse', 'HEAD')), inputs, digest: hash(JSON.stringify(inputs)), owners });
  console.log(JSON.stringify({ mode, inputs: paths.length, owners: owners.map(({ role, head, statusCount }) => ({ role, head, statusCount })) }));
} else if (mode === 'auth') {
  assert.match(argument, /^\/tmp\/midas-auth-local-[A-Za-z0-9]+$/);
  const report = JSON.parse(readFileSync(path.join(argument, 'report.json')));
  const destination = path.join(output, path.basename(argument)); mkdirSync(destination, { recursive: true });
  const files = ['report.json', 'next.log', ...readdirSync(argument).filter(file => /^(chromium|webkit)-(paper(?:-390)?|positive-backtest|failure)\.png$/.test(file))];
  const imported = {};
  for (const file of files) {
    const input = path.join(argument, file), target = path.join(destination, file);
    assert.ok(!existsSync(target)); copyFileSync(input, target); imported[file] = hash(readFileSync(target));
    assert.equal(hash(readFileSync(input)), imported[file]);
  }
  write(path.basename(argument) + '-receipt.json', { source: argument, imported, sha: report.sha, dirty: report.dirty, passed: report.passed, provenance: 'LOCAL_PRECOMMIT_CONTENT_NOT_FUTURE_SHA_EXECUTION' });
  console.log(JSON.stringify({ mode, directory: destination, files: files.length, passed: report.passed }));
} else if (mode === 'postcommit') {
  const snapshot = JSON.parse(readFileSync(path.join(output, 'inputs-after.json')));
  const sha = text(git(root, 'rev-parse', 'HEAD'));
  const mismatch = Object.entries(snapshot.inputs).filter(([file, digest]) => hash(git(root, 'show', sha + ':' + file)) !== digest).map(([file]) => file);
  assert.deepEqual(mismatch, []);
  console.log(JSON.stringify({ sha, comparisons: Object.keys(snapshot.inputs).length, mismatches: mismatch, mode: 'COMMITTED_BLOB_IDENTITY_NOT_TEST_REEXECUTION' }));
} else throw new Error('snapshot before|after; auth /tmp/midas-auth-local-ID; postcommit');
