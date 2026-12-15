import { createHash } from 'node:crypto';
import { execFile as execFileCallback } from 'node:child_process';
import { lstat, readFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

const execFile = promisify(execFileCallback);
const REQUIRED_FILES = Object.freeze(['postgres.dump', 'roles.sql', 'graphql-bootstrap.sql', 'configuration.tar', 'valkey.rdb']);

function parseManifest(content) {
  const rows = [];
  for (const line of content.trim().split('\n').filter(Boolean)) {
    const match = line.match(/^([a-f0-9]{64})\s+\*?(.+)$/);
    if (!match) throw new Error('invalid SHA256SUMS line');
    const name = match[2];
    if (name !== path.basename(name) || name === 'SHA256SUMS') throw new Error('unsafe backup manifest path');
    rows.push({ expected: match[1], name });
  }
  if (rows.length === 0) throw new Error('empty backup manifest');
  if (new Set(rows.map(row => row.name)).size !== rows.length) throw new Error('duplicate backup manifest entry');
  return rows;
}

export async function verifyBackupDirectory(directory, adapters = {}) {
  if (!path.isAbsolute(directory)) throw new Error('absolute backup directory required');
  const read = adapters.readFile ?? readFile;
  const stat = adapters.lstat ?? lstat;
  const rows = parseManifest(await read(path.join(directory, 'SHA256SUMS'), 'utf8'));
  const names = new Set(rows.map(row => row.name));
  for (const required of REQUIRED_FILES) if (!names.has(required)) throw new Error(`required backup file missing: ${required}`);
  const files = [];
  for (const row of rows) {
    const target = path.join(directory, row.name);
    const metadata = await stat(target);
    if (!metadata.isFile() || metadata.isSymbolicLink()) throw new Error(`unsafe backup entry: ${row.name}`);
    const actual = createHash('sha256').update(await read(target)).digest('hex');
    if (actual !== row.expected) throw new Error(`checksum mismatch: ${row.name}`);
    files.push({ name: row.name, size: metadata.size, sha256Verified: true });
  }
  return { schema: 'midas.backup-verification.v1', directory: path.basename(directory), verified: true, files };
}

export async function inspectPostgresArchive(directory, runner = execFile) {
  const archive = path.join(directory, 'postgres.dump');
  const result = await runner('pg_restore', ['--list', archive], { maxBuffer: 4 * 1024 * 1024 });
  return { schema: 'midas.restore-readiness.v1', archive: path.basename(archive), readable: true,
    entries: String(result.stdout ?? '').split('\n').filter(line => line && !line.startsWith(';')).length };
}

export async function isolatedRestoreDrill(backup, sandbox) {
  for (const method of ['create', 'restore', 'verify', 'destroy']) {
    if (typeof sandbox?.[method] !== 'function') throw new Error(`sandbox.${method} required`);
  }
  const identity = await sandbox.create();
  let restored = false;
  let verified = false;
  try {
    await sandbox.restore(identity, backup);
    restored = true;
    const receipt = await sandbox.verify(identity);
    verified = receipt?.verified === true;
    if (!verified) throw new Error('restore verification failed');
    return { schema: 'midas.restore-drill.v1', restored, verified, isolated: true };
  } finally {
    await sandbox.destroy(identity);
  }
}

async function main() {
  const args = process.argv.slice(2);
  const verifyIndex = args.indexOf('--verify');
  if (verifyIndex < 0 || !args[verifyIndex + 1]) {
    throw new Error('usage: node backup-verifier.mjs --verify /absolute/backup-directory [--inspect-postgres]');
  }
  const directory = args[verifyIndex + 1];
  const verification = await verifyBackupDirectory(directory);
  const archive = args.includes('--inspect-postgres') ? await inspectPostgresArchive(directory) : undefined;
  process.stdout.write(`${JSON.stringify({ verification, archive })}\n`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch(error => {
    process.stderr.write(`${JSON.stringify({ event: 'backup_verification_failure', error: error instanceof Error ? error.message : 'unknown_error' })}\n`);
    process.exitCode = 1;
  });
}
