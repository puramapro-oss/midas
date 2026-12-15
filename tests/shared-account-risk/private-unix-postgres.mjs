// Requires initdb and pg_ctl on PATH. Only a new, private Unix-socket cluster is used.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdirSync, mkdtempSync } from 'node:fs';
import { resolve } from 'node:path';
import pg from 'pg';

export async function privateCluster(callback) {
  assert.notEqual(process.getuid(), 0);
  assert(!Object.keys(process.env).some(key => key.startsWith('PG') || key === 'NODE_PG_FORCE_NATIVE'));
  mkdirSync('test-results', { recursive: true });
  const dir = mkdtempSync(resolve('test-results/p'));
  assert(Buffer.byteLength(dir + '/.s.PGSQL.5432') < 104, 'Unix socket path too long');
  const data = dir + '/data';
  const user = 'risk_fixture';
  const run = (binary, ...args) => execFileSync(binary, ['-D', data, ...args], {
    timeout: 30_000, env: { PATH: process.env.PATH, LC_ALL: 'C', TZ: 'UTC' },
  });
  run('initdb', '--username=' + user, '--no-locale', '-E', 'UTF8', '--auth-host=reject', '--auth-local=trust',
    '-c', 'max_connections=12', '-c', 'shared_buffers=16MB', '-c', 'dynamic_shared_memory_type=mmap');
  appendFileSync(data + '/postgresql.conf', [
    '', "listen_addresses=''", "unix_socket_permissions=0700",
    "unix_socket_directories='" + dir.replaceAll("'", "''") + "'", 'port=5432', '',
  ].join('\n'));
  const sessions = Array.from({ length: 3 }, () => new pg.Client({
    user, host: dir, port: 5432, database: 'postgres', ssl: false, connectionTimeoutMillis: 5000,
    options: '-c statement_timeout=10000 -c lock_timeout=5000 -c idle_in_transaction_session_timeout=15000',
  }));
  run('pg_ctl', '-l', dir + '/postgres.log', '-w', '-t', '15', 'start');
  try {
    await Promise.all(sessions.map(session => session.connect()));
    const { rows } = await sessions[0].query('select current_setting(\'data_directory\') as data,inet_server_addr() as host');
    assert.deepEqual(rows[0], { data, host: null });
    await callback(...sessions);
  } finally {
    await Promise.allSettled(sessions.map(session => session.end()));
    run('pg_ctl', '-m', 'fast', '-w', '-t', '15', 'stop');
  }
}
