// Mechanical import of transferred, immutable QA only. No producer continuity/WIP.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const git = (...args) => execFileSync('/usr/bin/git', args, { maxBuffer: 32 * 1024 * 1024 });
const hash = value => createHash('sha256').update(value).digest('hex');
const packets = [
  ['T7', '8820fae9260adb731ebcf8e328939ea2f96aff92', 'audits/midas-t7-20261012/final-998299f/preparation-20261014/'],
  ['T8', '4b738844284389bad4f88ed9ce19303c05fcd0fc', 'audits/midas-t8-20261012/preparation-auth01-20261014/'],
];
const receipt = { at: new Date().toISOString(), scope: 'DOCUMENTARY_QA_ONLY_NOT_PRODUCT_PASS', packets: [] };
for (const [owner, sha, prefix] of packets) {
  const files = git('diff-tree', '--no-commit-id', '--name-only', '-r', sha, '--', prefix).toString().trim().split('\n');
  assert.ok(files.length && files.every(file => file.startsWith(prefix) && !existsSync(file)), 'Only new exact QA paths');
  const patch = git('diff', '--binary', '--full-index', sha + '^', sha, '--', prefix);
  execFileSync('/usr/bin/git', ['apply', '--check', '-'], { input: patch });
  execFileSync('/usr/bin/git', ['apply', '-'], { input: patch });
  receipt.packets.push({ owner, sha, patchSha256: hash(patch), files: files.map(file => {
    const expected = git('show', sha + ':' + file);
    assert.deepEqual(readFileSync(file), expected, file);
    return { path: file, sha256: hash(expected) };
  }) });
}
writeFileSync(new URL('./preparation-receipt.json', import.meta.url), JSON.stringify(receipt, null, 2) + '\n', { flag: 'wx' });
console.log(JSON.stringify(receipt.packets.map(({ owner, sha, files }) => ({ owner, sha, count: files.length }))));
