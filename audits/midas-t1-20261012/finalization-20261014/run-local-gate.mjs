// Evidence wrapper only. Reservation/port checks remain enforced by each gate.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const output = fileURLToPath(new URL('./', import.meta.url));
const gate = process.argv[2];
const commands = {
  backend: ['--test', '--test-reporter=tap', 'tests/authenticated/backend.integration.mjs'],
  postgres: ['tests/authenticated/run-postgres.mjs'],
};
assert.ok(Object.hasOwn(commands, gate));
assert.equal(Number(process.versions.node.split('.')[0]), 24);
const env = {
  PATH: path.dirname(process.execPath) + ':/opt/homebrew/bin:/usr/bin:/bin',
  MIDAS_AUTH_DIRECTORY: '/private/tmp/midas-t1-auth-20261013.DRRYpD',
  MIDAS_VALKEY_DIRECTORY: '/private/tmp/midas-t1-valkey-20261013.0pGK2c/valkey-8.1.10/src',
};
const startedAt = new Date().toISOString();
const stamp = startedAt.replaceAll(/[:.]/g, '-');
const snapshot = spawnSync(process.execPath, [path.join(output, 'seal-evidence.mjs'), 'snapshot', gate + '-' + stamp.toLowerCase()], { cwd: root, env, encoding: 'utf8' });
assert.equal(snapshot.status, 0, snapshot.stderr);
const result = spawnSync(process.execPath, commands[gate], { cwd: root, env, encoding: 'utf8', timeout: 300000, maxBuffer: 16 * 1024 * 1024 });
const log = (result.stdout ?? '') + '\nSTDERR\n' + (result.stderr ?? '');
assert.doesNotMatch(log, /eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/, 'Unredacted JWT forbidden');
writeFileSync(path.join(output, stamp + '-' + gate + '.log'), log, { flag: 'wx' });
const record = { gate, startedAt, finishedAt: new Date().toISOString(), command: [process.execPath, ...commands[gate]], status: result.status, signal: result.signal, error: result.error?.message ?? null, inputs: 'inputs-' + gate + '-' + stamp.toLowerCase() + '.json', provenance: 'LOCAL_PRECOMMIT_CONTENT_NOT_FUTURE_SHA_EXECUTION' };
writeFileSync(path.join(output, stamp + '-' + gate + '.json'), JSON.stringify(record, null, 2) + '\n', { flag: 'wx' });
console.log(JSON.stringify(record));
console.log(log);
process.exitCode = result.status ?? 1;
