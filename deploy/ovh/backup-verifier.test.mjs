import assert from 'node:assert/strict';
import { execFile as execFileCallback } from 'node:child_process';
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { access, mkdir, mkdtemp, readFile, realpath, rename, rm, stat, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { inspectPostgresArchive, isolatedRestoreDrill, verifyBackupDirectory } from './backup-verifier.mjs';

const execFile = promisify(execFileCallback);
const artifactNames = ['postgres.dump', 'valkey.rdb', 'roles.sql', 'graphql-bootstrap.sql', 'configuration.tar'];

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

test('backup verifier rejects absolute paths, traversal and self references', async () => {
  for (const name of ['/tmp/secret', '../secret', 'nested/secret', 'SHA256SUMS']) {
    const readFile = async () => `${'0'.repeat(64)}  ${name}\n`;
    await assert.rejects(verifyBackupDirectory('/tmp/synthetic', { readFile }), /unsafe backup manifest path/);
  }
});

test('backup verifier requires each artifact in the manifest, including an existing Valkey dump', async t => {
  const directory = await fixture(t);
  const original = await readFile(path.join(directory, 'SHA256SUMS'), 'utf8');
  for (const name of artifactNames) {
    await writeFile(path.join(directory, 'SHA256SUMS'), original.split('\n').filter(line => !line.endsWith(`  ${name}`)).join('\n'));
    await assert.rejects(verifyBackupDirectory(directory), { message: `required backup file missing: ${name}` });
  }
});

test('backup verifier rejects missing, tampered and symlinked Valkey dumps', async t => {
  const directory = await fixture(t);
  const valkey = path.join(directory, 'valkey.rdb');
  await writeFile(valkey, 'tampered');
  await assert.rejects(verifyBackupDirectory(directory), /checksum mismatch: valkey.rdb/);
  await rm(valkey);
  await assert.rejects(verifyBackupDirectory(directory), { code: 'ENOENT' });
  await symlink(path.join(directory, 'postgres.dump'), valkey);
  await assert.rejects(verifyBackupDirectory(directory), /unsafe backup entry: valkey.rdb/);
});

async function resolveExecutable(name) {
  for (const directory of (process.env.PATH ?? '').split(path.delimiter)) {
    if (!path.isAbsolute(directory)) continue;
    const candidate = path.join(directory, name);
    try {
      await access(candidate, constants.X_OK);
      if ((await stat(candidate)).isFile()) return await realpath(candidate);
    } catch (error) {
      if (!['ENOENT', 'ENOTDIR', 'EACCES'].includes(error.code)) throw error;
    }
  }
  return undefined;
}

const shellQuote = value => "'" + value.replaceAll("'", "'\\''") + "'";

async function producerFixture(t, commands) {
  const directory = await mkdtemp(path.join(os.tmpdir(), "midas-backup producer's [test]."));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const root = path.join(directory, 'midas');
  const scripts = path.join(directory, 'scripts');
  const bin = path.join(directory, 'bin');
  const calls = path.join(directory, 'docker-calls.jsonl');
  for (const name of ['runtime', 'production/supabase']) await mkdir(path.join(root, name), { recursive: true });
  await mkdir(scripts);
  await mkdir(bin);
  for (const [name, executable] of Object.entries(commands)) await symlink(executable, path.join(bin, name));
  for (const name of ['runtime/.env', 'runtime/valkey.password', 'runtime/valkey.acl',
    'production/supabase/runtime.conf', 'production/supabase/google-oauth.secret']) {
    await writeFile(path.join(root, name), 'synthetic-only\n', { mode: 0o600 });
  }
  for (const name of ['backup-production.sh', 'encrypt-production-backup.sh']) {
    const source = await readFile(new URL('./' + name, import.meta.url), 'utf8');
    assert.ok(source.includes('/opt/purama/apps/midas'));
    // The fixed prefix is unquoted in assignments, the volume argument and the Bash regex.
    await writeFile(path.join(scripts, name), source.replaceAll('/opt/purama/apps/midas', shellQuote(root)), { mode: 0o700 });
  }
  // Only Docker is simulated. Unknown commands fail instead of reaching a real daemon.
  const dockerSource = [
    "const fs = require('node:fs');",
    "const path = require('node:path');",
    'const root = ' + JSON.stringify(root) + ';',
    'const calls = ' + JSON.stringify(calls) + ';',
    'const args = process.argv.slice(2);',
    "const db = 'purama-midas-supabase-db-production';",
    'const same = expected => JSON.stringify(args) === JSON.stringify(expected);',
    "if (same(['inspect', db]) || same(['inspect', 'purama-midas-valkey'])) {}",
    "else if (same(['exec', db, 'pg_dump', '-U', 'postgres', '-d', 'postgres', '-Fc'])) process.stdout.write('synthetic-pg-archive');",
    "else if (same(['exec', db, 'pg_dumpall', '-U', 'supabase_admin', '--roles-only', '--no-role-passwords'])) process.stdout.write('CREATE ROLE synthetic;');",
    "else if (same(['exec', db, 'psql', '-U', 'supabase_admin', '-d', 'postgres', '-At', '-v', 'ON_ERROR_STOP=1', '-c', \"SELECT pg_get_functiondef('graphql_public.graphql(text,text,jsonb,jsonb)'::regprocedure);\"])) process.stdout.write('SELECT 1;');",
    'else {',
    "  const mount = args[7] ?? '';",
    "  const target = mount.endsWith(':/backup') ? mount.slice(0, -8) : '';",
    "  const command = 'REDISCLI_AUTH=\"$(sed -n \"1p\" /run/secrets/valkey_password)\" redis-cli --no-auth-warning --user midas -h purama-midas-valkey --rdb /backup/valkey.rdb';",
    "  const expected = ['run', '--rm', '--network', 'purama-midas-valkey', '-v', root + '/runtime/valkey.password:/run/secrets/valkey_password:ro', '-v', mount, 'redis:7-alpine', 'sh', '-ec', command];",
    "  if (!same(expected) || path.dirname(target) !== path.join(root, 'backups') || !/^[0-9]{8}T[0-9]{6}Z$/.test(path.basename(target))) throw new Error('unexpected Docker command');",
    "  fs.writeFileSync(path.join(target, 'valkey.rdb'), 'synthetic-rdb', { mode: 0o600 });",
    "  fs.writeFileSync(path.join(target, 'unrelated.txt'), 'not a backup artifact');",
    "  fs.writeFileSync(path.join(target, 'unrelated.cms'), 'not an encrypted backup artifact');",
    '}',
    "fs.appendFileSync(calls, JSON.stringify(args) + '\\n');",
  ].join('\n');
  const dockerScript = path.join(directory, 'docker simulation.cjs');
  await writeFile(dockerScript, dockerSource, { mode: 0o600 });
  // Exercise spaces and apostrophes even when the real Node installation has neither.
  const nodeDirectory = path.join(directory, "node tools'quoted");
  await mkdir(nodeDirectory);
  const nodeExecutable = path.join(nodeDirectory, 'node');
  await symlink(process.execPath, nodeExecutable);
  await writeFile(path.join(bin, 'docker'),
    '#!/bin/sh\nexec ' + shellQuote(nodeExecutable) + ' ' + shellQuote(dockerScript) + ' "$@"\n', { mode: 0o700 });
  const env = { PATH: bin, LANG: 'C', LC_ALL: 'C', TZ: 'UTC' };
  await execFile('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2',
    '-subj', '/CN=synthetic-backup.test', '-keyout', path.join(directory, 'recovery.key'),
    '-out', path.join(root, 'runtime/backup-recipient.pem')], { env, timeout: 30_000 });
  const result = await execFile('bash', [path.join(scripts, 'backup-production.sh')], { env, timeout: 30_000 });
  const target = result.stdout.match(/^BACKUP_OK (.+)$/m)?.[1];
  assert.ok(target);
  assert.equal(path.dirname(target), path.join(root, 'backups'));
  const dockerCalls = (await readFile(calls, 'utf8')).trim().split('\n').map(line => JSON.parse(line));
  assert.equal(dockerCalls.length, 6);
  return { directory, target, env };
}

test('production backup scripts emit portable manifests accepted by the verifier', async t => {
  const commands = {};
  const missing = [];
  for (const name of ['bash', 'date', 'install', 'mkdir', 'chmod', 'tar', 'dirname', 'openssl', 'sha256sum']) {
    const executable = await resolveExecutable(name);
    if (executable) commands[name] = executable;
    else missing.push(name);
  }
  if (missing.length > 0) {
    t.skip('NON TESTÉ intégration : exécutables requis absents du PATH : ' + missing.join(', '));
    return;
  }
  t.diagnostic('Intégration réelle : sha256sum=' + commands.sha256sum + ', openssl=' + commands.openssl);
  const { directory, target, env } = await producerFixture(t, commands);
  await t.test('plaintext manifest contains exactly five relative artifact names', async () => {
    const manifest = await readFile(path.join(target, 'SHA256SUMS'), 'utf8');
    const names = manifest.trim().split('\n').map(line => line.slice(66));
    assert.deepEqual(names.sort(), [...artifactNames].sort());
    const receipt = await verifyBackupDirectory(target);
    assert.equal(receipt.verified, true);
    assert.deepEqual(receipt.files.map(file => file.name).sort(), [...artifactNames].sort());
  });
  await t.test('encrypted manifest contains exactly the same five artifacts with CMS suffixes', async () => {
    const manifest = await readFile(path.join(target, 'ENCRYPTED_SHA256SUMS'), 'utf8');
    const names = manifest.trim().split('\n').map(line => line.slice(66));
    assert.deepEqual(names.sort(), artifactNames.map(name => name + '.cms').sort());
    for (const name of [...artifactNames, ...names, 'SHA256SUMS', 'ENCRYPTED_SHA256SUMS']) {
      assert.equal((await stat(path.join(target, name))).mode & 0o777, 0o600);
    }
  });
  await t.test('both manifests remain valid after moving a backup without rewriting it', async () => {
    const moved = path.join(directory, 'moved-backup');
    await rename(target, moved);
    for (const manifest of ['SHA256SUMS', 'ENCRYPTED_SHA256SUMS']) {
      const { stdout } = await execFile('sha256sum', ['--check', manifest], { cwd: moved, env, timeout: 5_000 });
      assert.equal(stdout.trim().split('\n').length, 5);
    }
    assert.equal((await verifyBackupDirectory(moved)).verified, true);
  });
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
