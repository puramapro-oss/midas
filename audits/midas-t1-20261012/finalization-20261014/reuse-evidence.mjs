// No tests run here. Compare exact input closures of already executed gates.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../../../', import.meta.url));
process.chdir(root);
const directory = 'audits/midas-t1-20261012/integrated-gates/';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const files = [...new Set(execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z']).toString().split('\0'))].filter(p => p && !p.split('/').some(x => x.startsWith('.env')));
const common = p => /^(package(-lock)?\.json|test\/|vitest.config.|next.config.|tests\/midasquota\/build-guard.cjs)/.test(p);
const selectors = {
  unit: p => common(p) || /^src\/.*\.(ts|json)$/.test(p),
  react: p => common(p) || /^(src\/|tsconfig.json|audits\/midas-t4-20261012\/source-loader.mjs)/.test(p),
  paper: p => common(p) || /^(tests\/paper\/|src\/lib\/trading\/|src\/lib\/risk\/|src\/lib\/exchange\/|src\/types\/|supabase\/migrations\/)/.test(p),
  quota: p => common(p) || /^(tests\/midasquota\/|src\/lib\/trading\/|src\/lib\/risk\/|src\/lib\/exchange\/|src\/types\/|supabase\/migrations\/|audits\/midas-t4-20261012\/source-loader.mjs)/.test(p),
  historical: p => common(p) || /^(tests\/r3-fault-market-prices.spec.cjs|tests\/cron-prime-tranches-atomic-claim.spec.cjs|src\/app\/api\/market\/|src\/app\/api\/cron\/prime-tranches\/|src\/lib\/data\/(read-transport|binance|market-prices)|audits\/midas-t4-20261012\/source-loader.mjs)/.test(p),
  serviceWorker: p => /^(package(-lock)?\.json|public\/sw\.(js|test.cjs))$/.test(p),
  authFixtures: p => /^(package(-lock)?\.json|tests\/authenticated\/(guard.test.mjs|market-fixture.cjs|market-fixture.test.mjs)|tests\/midasquota\/build-guard.cjs)$/.test(p),
};
const latest = label => readdirSync(directory).filter(p => p.endsWith('-' + label + '.json')).sort().at(-1);
const currentDependencies = JSON.parse(readFileSync(directory + latest('typecheck'))).dependencies;
const results = [];
for (const [label, select] of Object.entries(selectors)) {
  const proof = directory + latest(label), record = JSON.parse(readFileSync(proof));
  assert.equal(record.status, 0, proof);
  assert.equal(record.node, process.version);
  assert.equal(record.installedLockSha256, hash(readFileSync('node_modules/.package-lock.json')));
  assert.deepEqual(record.dependencies, currentDependencies);
  const selected = [...new Set([...Object.keys(record.inputs), ...files])].filter(select).sort();
  const mismatches = selected.filter(p => !existsSync(p) || !record.inputs[p] || record.inputs[p] !== hash(readFileSync(p)));
  const outsideChanges = Object.keys(record.inputs).filter(p => !select(p) && !p.startsWith('audits/') && (!existsSync(p) || record.inputs[p] !== hash(readFileSync(p))));
  const outsideAdditions = files.filter(p => !select(p) && !record.inputs[p] && /^(src|tests|test|scripts|public|supabase|migrations|e2e)\//.test(p));
  assert.deepEqual(mismatches, [], label + ' changed input closure');
  results.push({ label, proof, proofSha256: hash(readFileSync(proof)), command: record.command, status: 'REUSED_BY_INPUT_IDENTITY_NOT_RERUN', selected: Object.fromEntries(selected.map(p => [p, record.inputs[p]])), outsideChanges, outsideAdditions });
}
const report = { at: new Date().toISOString(), head: execFileSync('git', ['rev-parse', 'HEAD']).toString().trim(), node: process.version, results,
  review: 'Source closures reviewed by T1. Node loaders use explicit aliases, not tsconfig exclusion lists. Browser/auth harness and TSX changes are outside Node unit/paper/quota scopes. React includes all src and current config. No provider, browser, full runtime or independent ACK inferred.' };
writeFileSync(new URL('./reuse-proof.json', import.meta.url), JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
console.log(JSON.stringify(results.map(({ label, selected, status }) => ({ label, comparisons: Object.keys(selected).length, status }))));
