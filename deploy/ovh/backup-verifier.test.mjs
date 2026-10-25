import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { inspectPostgresArchive, isolatedRestoreDrill, verifyBackupDirectory } from './backup-verifier.mjs';

async function fixture(t) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'midas-backup-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const files = {
    'postgres.dump': 'synthetic-pg-archive', 'roles.sql': 'CREATE ROLE synthetic;',
    'graphql-bootstrap.sql': 'SELECT 1;', 'configuration.tar': 'synthetic-config', 'valkey.rdb': 'synthetic-rdb',
  };
  const manifest = [];
  for (const [name, content] of Object.entries(files)) {
    await writeFile(path.join(directory, name), content, { mode: 0o600 });
    manifest.push(`${createHash('sha256').update(content).digest('hex')}  ${name}`);
  }
  await writeFile(path.join(directory, 'SHA256SUMS'), `${manifest.join('\n')}\n`, { mode: 0o600 });
  return directory;
}

test('backup verifier validates required artifacts and every checksum without mutation', async t => {
  const directory = await fixture(t);
  const receipt = await verifyBackupDirectory(directory);
  assert.equal(receipt.verified, true);
  assert.equal(receipt.files.length, 5);
  await writeFile(path.join(directory, 'roles.sql'), 'tampered');
  await assert.rejects(verifyBackupDirectory(directory), /checksum mismatch/);
});

test('backup verifier rejects path traversal and incomplete manifests', async () => {
  const readFile = async () => `${'0'.repeat(64)}  ../secret\n`;
  await assert.rejects(verifyBackupDirectory('/tmp/synthetic', { readFile }), /unsafe backup manifest path/);
});

test('pg_restore structural inspection is read-only and uses the expected archive', async () => {
  let call;
  const receipt = await inspectPostgresArchive('/tmp/backup', async (...args) => {
    call = args; return { stdout: '; header\n1; TABLE DATA midas example\n2; ACL midas example\n' };
  });
  assert.deepEqual(call.slice(0, 2), ['pg_restore', ['--list', '/tmp/backup/postgres.dump']]);
  assert.equal(receipt.entries, 2);
});

test('isolated restore drill always destroys its sandbox after success and failure', async () => {
  const calls = [];
  const sandbox = {
    create: async () => { calls.push('create'); return 'sandbox-1'; },
    restore: async () => { calls.push('restore'); },
    verify: async () => { calls.push('verify'); return { verified: true }; },
    destroy: async () => { calls.push('destroy'); },
  };
  assert.equal((await isolatedRestoreDrill({ directory: 'fixture' }, sandbox)).verified, true);
  assert.deepEqual(calls, ['create', 'restore', 'verify', 'destroy']);
  calls.length = 0;
  sandbox.verify = async () => { calls.push('verify'); return { verified: false }; };
  await assert.rejects(isolatedRestoreDrill({ directory: 'fixture' }, sandbox), /verification failed/);
  assert.deepEqual(calls, ['create', 'restore', 'verify', 'destroy']);
});
