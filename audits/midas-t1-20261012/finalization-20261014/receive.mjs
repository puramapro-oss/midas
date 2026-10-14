// Mechanical receipt of explicitly transferred deltas; never imports owner WIP.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
const root = process.cwd();
const hash = data => createHash('sha256').update(data).digest('hex');
const git = (...args) => execFileSync('/usr/bin/git', args, { cwd: root, maxBuffer: 64 * 1024 * 1024 });
assert.equal(git('rev-parse', 'HEAD').toString().trim(), '998299f5281983dd3bdddce44a983eabb6bbf4c1');
const packets = [
  ['T2', '4bac75dde3c38eeee4ea67a348d7b0c4acc62fda', ['tests/authenticated/security-cases.mjs', 'tests/authenticated/security-cases.test.mjs', 'audits/midas-t2-20261012/sec-626']],
  ['T3', '26f551a95ef820cefd25dbf02126b40115f7916e', ['audits/midas-t3-20261012/pm-faults-626a02c']],
  ['T4', '8233aa731619ced62203127c7a1abc10d7f346fe', ['src/lib/trading/backtest-client.ts', 'src/lib/trading/backtest-contract.ts', 'src/app/api/backtest/run/route.ts', 'audits/midas-t4-20261012/bt-faults-626a02c']],
  ['T8', 'cd589d82943d6751e27ceaccb862c44416ad6efa', ['audits/midas-t8-20261012']],
];
const report = { at: new Date().toISOString(), base: git('rev-parse', 'HEAD').toString().trim(), receipts: [], ownersBefore: {} };
for (const role of ['t2-identity', 't3-paper', 't4-reports', 't5-data', 't6-agents', 't7-ui', 't8-qa']) {
  const dir = path.resolve(root, '..', `midas-${role}-20261012`);
  const run = (...args) => execFileSync('/usr/bin/git', ['-C', dir, ...args], { maxBuffer: 64 * 1024 * 1024 });
  report.ownersBefore[role] = { head: run('rev-parse', 'HEAD').toString().trim(), status: run('status', '--porcelain=v1', '-uall').toString(),
    indexSha256: hash(readFileSync(run('rev-parse', '--git-path', 'index').toString().trim())),
    stagedSha256: hash(run('diff', '--cached', '--binary', '--full-index')), unstagedSha256: hash(run('diff', '--binary', '--full-index')) };
}
for (const [owner, sha, allowlist] of packets) {
  const files = git('diff-tree', '--no-commit-id', '--name-only', '-r', sha, '--', ...allowlist).toString().trim().split('\n');
  assert.ok(files.every(file => allowlist.some(allowed => file === allowed || file.startsWith(allowed + '/'))));
  const patch = git('diff', '--binary', '--full-index', sha + '^', sha, '--', ...files);
  execFileSync('/usr/bin/git', ['apply', '--check', '--whitespace=nowarn', '-'], { cwd: root, input: patch });
  execFileSync('/usr/bin/git', ['apply', '--whitespace=nowarn', '-'], { cwd: root, input: patch });
  report.receipts.push({ owner, sha, parent: git('rev-parse', sha + '^').toString().trim(), patchSha256: hash(patch),
    files: files.map(file => { const expected = git('show', sha + ':' + file); assert.deepEqual(readFileSync(file), expected, file); return { path: file, sha256: hash(expected) }; }) });
}
const t6 = '../midas-t6-agents-20261012/audits/midas-t6-20261012/lots-626a02c/new-delta.patch';
const patch = readFileSync(t6);
assert.equal(hash(patch), '77851df370b2e2cac993304f8a3dcac24b433d253b961bbc84473975606c5726');
const paths = [...patch.toString().matchAll(/^diff --git a\/(\S+) b\/\1$/gm)].map(match => match[1]);
assert.equal(paths.length, 13);
for (const file of paths) assert.deepEqual(readFileSync(file), git('show', '626a02c:' + file), file + ' base drift');
execFileSync('/usr/bin/git', ['apply', '--check', '-'], { cwd: root, input: patch });
execFileSync('/usr/bin/git', ['apply', '-'], { cwd: root, input: patch });
report.receipts.push({ owner: 'T6', sha: null, patchSha256: hash(patch), source: path.resolve(t6), files: paths.map(file => ({ path: file, sha256: hash(readFileSync(file)) })) });
writeFileSync(new URL('./receipt.json', import.meta.url), JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
console.log(JSON.stringify(report.receipts.map(({ owner, sha, files }) => ({ owner, sha, files: files.length }))));
