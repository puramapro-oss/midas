// T1 evidence-only adaptation of capture-corrections.mjs. Explicit safe inputs.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, existsSync, copyFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../../../', import.meta.url));
const output = fileURLToPath(new URL('./', import.meta.url));
const hash = value => createHash('sha256').update(value).digest('hex');
const git = (...args) => execFileSync('/usr/bin/git', args, { cwd: root, maxBuffer: 32 * 1024 * 1024 });
const save = (name, value) => writeFileSync(path.join(output, name), JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
const [mode, argument] = process.argv.slice(2);
if (mode === 'auth') {
  assert.match(argument, /^\/private\/tmp\/midas-auth-local-[A-Za-z0-9]+$/);
  const report = JSON.parse(readFileSync(path.join(argument, 'report.json')));
  const files = ['report.json', 'next.log', ...readdirSync(argument).filter(file => /^(chromium|webkit)-(paper(?:-390)?|positive-backtest|failure)\.png$/.test(file))];
  const destination = path.join(output, path.basename(argument));
  assert.ok(!existsSync(destination)); mkdirSync(destination);
  const imported = {};
  for (const file of files) {
    const source = path.join(argument, file), target = path.join(destination, file);
    const bytes = readFileSync(source);
    if (!file.endsWith('.png')) assert.doesNotMatch(bytes.toString(), /eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/, 'Unredacted JWT forbidden');
    copyFileSync(source, target); imported[file] = hash(bytes);
    assert.equal(hash(readFileSync(target)), imported[file]);
  }
  save(path.basename(argument) + '-receipt.json', { source: argument, imported, sha: report.sha, dirty: report.dirty,
    passed: report.passed, provenance: 'LOCAL_PRECOMMIT_CONTENT_NOT_FUTURE_SHA_EXECUTION' });
  console.log(JSON.stringify({ mode, passed: report.passed, files: files.length, destination }));
} else if (mode === 'snapshot') {
  assert.match(argument, /^[a-z][a-z0-9-]+$/);
  const paths = [...new Set(git('ls-files', '--cached', '--others', '--exclude-standard', '-z').toString().split('\0'))]
    .filter(file => file && !file.split('/').some(part => part.startsWith('.env')) &&
      (/^(src|tests|test|scripts|public|supabase|migrations|e2e|mobile)\//.test(file) || /^(package(-lock)?\.json|.*\.config\.[cm]?[jt]s|tsconfig\.json|next-env\.d\.ts|vercel\.json|\.github\/workflows\/playwright\.yml)$/.test(file))).sort();
  const inputs = Object.fromEntries(paths.map(file => [file, hash(readFileSync(path.join(root, file)))]));
  save('inputs-' + argument + '.json', { at: new Date().toISOString(), head: git('rev-parse', 'HEAD').toString().trim(),
    inputs, digest: hash(JSON.stringify(inputs)), installedLockSha256: hash(readFileSync(path.join(root, 'node_modules/.package-lock.json'))) });
  console.log(JSON.stringify({ mode, inputs: paths.length, digest: hash(JSON.stringify(inputs)) }));
} else if (mode === 'postcommit') {
  const snapshot = JSON.parse(readFileSync(path.join(output, 'inputs-final.json')));
  const sha = git('rev-parse', 'HEAD').toString().trim();
  const mismatch = Object.entries(snapshot.inputs).filter(([file, digest]) => hash(git('show', sha + ':' + file)) !== digest).map(([file]) => file);
  assert.deepEqual(mismatch, []);
  console.log(JSON.stringify({ sha, comparisons: Object.keys(snapshot.inputs).length, mismatches: mismatch,
    mode: 'COMMITTED_BLOB_IDENTITY_NOT_TEST_REEXECUTION' }));
} else throw new Error('auth /private/tmp/midas-auth-local-ID | snapshot NAME | postcommit');
