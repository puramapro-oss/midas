import assert from 'node:assert/strict';
import { readdir, readFile, mkdir, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import path from 'node:path';
const root = process.cwd();
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const batches = [
 ['midas-t2-identity-20261012', 'audits/midas-t2-20261012', ['C6D1764-PAPER-BACKTEST-SECURITY.md','C6D1764-SECURITY-BLOBS.json','c6-security-blobs.cjs']],
 ['midas-t3-paper-20261012', 'audits/midas-t3-20261012/fixtures-c6d1764'],
 ['midas-t4-reports-20261012', 'audits/midas-t4-20261012/positive-backtest-c6d1764'],
 ['midas-t6-agents-20261012', 'audits/midas-t6-20261012/consumer-audit-c6d1764'],
 ['midas-t7-ui-20261012', 'audits/midas-t7-20261012/visual-final-c6d1764'],
];
const receipt = { receivedAt: new Date().toISOString(), productImports: 0, files: [] };
for (const [worktree, directory, allowlist] of batches) {
 const source = path.resolve(root, '..', worktree);
 const head = execFileSync('git',['rev-parse','HEAD'],{cwd:source,encoding:'utf8'}).trim();
 const entries = allowlist ?? await readdir(path.join(source,directory));
 let manifest;
 if (worktree.startsWith('midas-t4')) manifest = JSON.parse(await readFile(path.join(source,directory,'packet-manifest.json'),'utf8'));
 for (const file of entries) {
  assert.ok(!file.startsWith('.') && !file.includes('/'));
  const relative = directory + '/' + file;
  const bytes = await readFile(path.join(source,relative));
  if (manifest && file !== 'packet-manifest.json') assert.equal(hash(bytes),manifest.files[file].sha256,relative);
  if (worktree.startsWith('midas-t7')) assert.deepEqual(bytes,execFileSync('git',['show',head+':'+relative],{cwd:source}));
  await mkdir(path.dirname(path.join(root,relative)),{recursive:true});
  await writeFile(path.join(root,relative),bytes,{flag:'wx'});
  receipt.files.push({source:worktree,head,path:relative,sha256:hash(bytes),bytes:bytes.length,committed:worktree.startsWith('midas-t7')});
 }
}
await writeFile('audits/midas-t1-20261012/corrections-20261013/qa-receipt.json',JSON.stringify(receipt,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({files:receipt.files.length,productImports:0}));
