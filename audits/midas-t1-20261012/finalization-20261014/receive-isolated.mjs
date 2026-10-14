// Exact mechanical receipt of explicitly transferred packets; never producer WIP.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
const root = process.cwd();
const hash = value => createHash('sha256').update(value).digest('hex');
const readJSON = path => JSON.parse(readFileSync(path));
const received = { at: new Date().toISOString(), base: execFileSync('git', ['rev-parse', 'HEAD']).toString().trim(), packets: [] };
const t2 = '../midas-t2-identity-20261012/audits/midas-t2-20261012/auth01-r1-patch-20261014';
const t5 = '../midas-t5-data-20261012/audits/midas-t5-20261012/whale-guard-998299f';
const t6 = '../midas-t6-agents-20261012/audits/midas-t6-20261012/consumer-c01-c02-verification-20261014';
for (const row of readJSON(t2 + '/base-manifest.json').base_files) assert.equal(hash(readFileSync(row.path)), row.sha256, row.path);
for (const [file, expected] of Object.entries(readJSON(t6 + '/source-manifest.json').files)) assert.equal(hash(readFileSync(file)), expected.sha256, file);
for (const [file, expected] of [
  ['src/lib/data/whale-alert.ts', '7eba2c3a226cbfe2ce422e1eb5adbbda0b8453344e5c609ce84cd1d20d95b6d1'],
  ['src/lib/data/legacy-readers-boundary.test.ts', 'e2d45fba85ee668bc41c2c9e4c2e0406a71c837cdb3fa7fdda6bf2416fbddd15'],
]) assert.equal(hash(readFileSync(file)), expected, file);
assert.equal(hash(readFileSync(t2 + '/SHA256SUMS')), '4a797dfade3ee95f1ad28946844de66c7dee2369bb0dd64ad3023e5943328924');
assert.equal(hash(readFileSync(t5 + '/proof.json')), 'b008b5264838c65e7b25d315512cf5c95fb193ada0620831603681dc73d976ee');
assert.equal(hash(readFileSync(t6 + '/proof-index.json')), '41c62af86f26b04c809844aad9015652dc107bc30d728b4b41770a419d07c47a');
const packets = [
  { owner: 'T2', source: t2, seal: 'SHA256SUMS', files: Object.fromEntries(readFileSync(t2 + '/SHA256SUMS', 'utf8').trim().split('\n').map(line => { const [, sha, file] = line.match(/^([a-f0-9]{64})  (.+)$/); return [file, sha]; })), patch: 'AUTH01-R1.patch', patchHash: '5fa8edbe65b388c9dc4599a21cab6b7cf9c9c99c8c0d0b9fe383276a9f290973' },
  { owner: 'T5', source: t5, seal: 'SHA256SUMS.json', files: readJSON(t5 + '/SHA256SUMS.json'), patch: 'whale-guard.patch', patchHash: '0d3005fc21301ba2f7cdc94f78a36f799f85c84bbb7bfb4cfd6a1e8ba3bc65bf' },
  { owner: 'T6', source: t6, seal: 'proof-index.json', files: Object.fromEntries(Object.entries(readJSON(t6 + '/proof-index.json').files).map(([file, value]) => [file, value.sha256])) },
];
// Verify the entire transfer and all applications before the first write.
for (const packet of packets) {
  packet.destination = packet.source.slice(packet.source.indexOf('audits/'));
  assert.ok(!existsSync(packet.destination), 'New packet paths only');
  packet.files[packet.seal] = hash(readFileSync(packet.source + '/' + packet.seal));
  for (const [file, expected] of Object.entries(packet.files)) {
    assert.ok(!file.startsWith('/') && !file.split('/').includes('..') && !file.split('/').some(part => part.startsWith('.env')));
    assert.equal(hash(readFileSync(packet.source + '/' + file)), expected, file);
  }
  if (packet.patch) {
    const patch = readFileSync(packet.source + '/' + packet.patch);
    assert.equal(hash(patch), packet.patchHash);
    execFileSync('git', ['apply', '--check', '-'], { input: patch });
  }
}
for (const packet of packets) {
  for (const [file, expected] of Object.entries(packet.files)) {
    const target = resolve(root, packet.destination, file);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, readFileSync(packet.source + '/' + file), { flag: 'wx' });
    assert.equal(hash(readFileSync(target)), expected);
  }
  if (packet.patch) execFileSync('git', ['apply', '-'], { input: readFileSync(packet.source + '/' + packet.patch) });
  received.packets.push({ owner: packet.owner, source: packet.source, destination: packet.destination, files: packet.files, appliedPatch: packet.patch ?? null, note: packet.owner === 'T6' ? 'Evidence only; product correction already T1, not reapplied' : 'Transferred exact patch' });
}
for (const [file, expected] of [
  ['src/app/login/page.tsx', '5956439937897e8b83ec196a2d9fd3243d8c32637e0a2ddf9c56daa43a584b4f'],
  ['src/lib/data/whale-alert.ts', '175d0522564abdbb18db8ad6303ec5f58175faee94dba4a6b960d873ced14508'],
  ['src/lib/data/legacy-readers-boundary.test.ts', '9583ff23e7cfc454d486f69fdd3e32d21f28b90772e244d61d755bb9711982e7'],
]) assert.equal(hash(readFileSync(file)), expected, file);
writeFileSync(new URL('./isolated-receipt.json', import.meta.url), JSON.stringify(received, null, 2) + '\n', { flag: 'wx' });
console.log(JSON.stringify(received.packets.map(row => ({ owner: row.owner, files: Object.keys(row.files).length, appliedPatch: row.appliedPatch }))));
