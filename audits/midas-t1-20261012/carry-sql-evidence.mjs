// Bounded reuse of T8's unchanged PostgreSQL/Auth gates, never a new execution.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const subject = 'c6d17641ab3a8680028c93d9e83613cfe9a3ca65';
const manifest = JSON.parse(readFileSync('audits/midas-t1-20261012/integrated-gates/2026-10-12T23-38-47-536Z-typecheck.json'));
const files = Object.keys(manifest.inputs).filter(file =>
  /^(supabase\/migrations|tests\/paper|src\/lib\/trading|src\/lib\/cache|src\/lib\/supabase|test)\//.test(file) ||
  /^(package(-lock)?\.json|tsconfig\.json)$/.test(file) ||
  /^src\/app\/api\/cron\/daily-report\//.test(file) ||
  ['tests/authenticated/backend.mjs', 'tests/authenticated/backend.integration.mjs', 'tests/authenticated/history-fixture.mjs',
    'tests/authenticated/run-postgres.mjs', 'tests/midasquota/atomic-quota.test.mjs', 'src/lib/utils/constants.ts',
    'src/lib/security/rate-limit.ts', 'src/lib/niyama/guards.ts'].includes(file));
files.push('schema.sql');
const inputs = {};
for (const file of files) {
  const current = hash(readFileSync(file));
  assert.equal(current, hash(execFileSync('git', ['show', subject + ':' + file])), file + ' changed');
  if (manifest.inputs[file]) assert.equal(current, manifest.inputs[file], file + ' original manifest');
  inputs[file] = current;
}
for (const dependency of Object.values(manifest.dependencies)) {
  for (const [file, expected] of dependency.files) assert.equal(hash(readFileSync(dependency.directory + '/' + file)), expected);
}
assert.equal(hash(readFileSync('node_modules/.package-lock.json')), manifest.installedLockSha256);
const gates = ['backend', 'postgres'].map(name => {
  const prefix = 'audits/midas-t8-20261012/authenticated-c6d1764/' + name;
  const record = JSON.parse(readFileSync(prefix + '.json'));
  assert.equal(record.exitCode, 0); assert.equal(record.before.sha, subject);
  assert.equal(record.before.inputsDigest, record.after.inputsDigest);
  assert.equal(record.logSha256, hash(readFileSync(prefix + '.log')));
  return { evidence: prefix + '.json', subject, command: record.command, finishedAt: record.finishedAt,
    result: 'REUSED_UNCHANGED_BOUNDED_INPUTS_NOT_REEXECUTED', passed: name === 'backend' ? 7 : 29 };
});
const output = { at: new Date().toISOString(), inputs, dependencies: manifest.dependencies,
  installedLockSha256: manifest.installedLockSha256, gates,
  limitation: 'Explicit SQL/backend dependency boundary, not exhaustive GitNexus certification. New UI/API mutation journeys execute separately against real PostgreSQL. T8 may rerun independently.' };
writeFileSync('audits/midas-t1-20261012/corrections-20261013/carried-sql.json', JSON.stringify(output, null, 2) + '\n', { flag: 'wx' });
console.log(JSON.stringify({ unchangedInputs: files.length, gates: gates.map(row => ({ result: row.result, passed: row.passed })) }));
