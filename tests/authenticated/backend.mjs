// Real, disposable GoTrue + PostgreSQL + PostgREST. No mocked Auth response.
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { randomBytes, createHmac, createHash } from 'node:crypto';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import http from 'node:http';
import net from 'node:net';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { buildAuthenticatedHistoryFixture } from './history-fixture.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const safeEnv = () => ({ PATH: process.env.PATH ?? '/usr/bin:/bin', TMPDIR: tmpdir(), LC_ALL: 'C', LANG: 'C' });
const migration = name => readFile(path.join(root, 'supabase/migrations', name), 'utf8');
export const authRelease = Object.freeze({ version: 'v2.197.0', commit: '4eee58f296d9698a1c2c0ae14d7a0b379c7622d3',
  archiveSha256: '3fb7998e7061e2c14f3f9555b1d94d447358c965395728e0d81eac82e0e5868b' });

export async function assertFreePorts(ports) {
  for (const port of ports) {
    const probe = net.createServer();
    probe.listen(port, '127.0.0.1');
    await once(probe, 'listening');
    await new Promise(resolve => probe.close(resolve));
  }
}

/** Ports/DB names are fixed, never accepted from a URL/environment. */
export async function startBackend({ authDirectory, postgresDirectory = '/opt/homebrew/opt/postgresql@18/bin',
  postgrestBinary = '/opt/homebrew/bin/postgrest', applyCorrections = true, allowSignup = false, portSet = 'default' } = {}) {
  assert.equal(Number(process.versions.node.split('.')[0]), 24, 'Node 24 required');
  assert.ok(path.isAbsolute(authDirectory ?? ''), 'Absolute verified Auth bundle required');
  const fixedPorts = {
    default: { gateway: 4643, auth: 4644, rest: 4645, postgres: 5643, app: 4612 },
    secondary: { gateway: 4743, auth: 4744, rest: 4745, postgres: 5743, app: 4712 },
  };
  assert.ok(Object.hasOwn(fixedPorts, portSet), 'Only fixed loopback port sets are allowed');
  const ports = fixedPorts[portSet];
  const archive = await readFile(path.join(authDirectory, 'auth-v2.197.0-darwin-arm64.tar.gz'));
  assert.equal(createHash('sha256').update(archive).digest('hex'), authRelease.archiveSha256);
  assert.match(execFileSync(path.join(authDirectory, 'auth'), ['version'], { env: safeEnv(), encoding: 'utf8' }), /v2\.197\.0/);
  await assertFreePorts([ports.gateway, ports.auth, ports.rest, ports.postgres]);
  const directory = await mkdtemp(path.join(tmpdir(), 'midas-auth-local-'));
  const data = path.join(directory, 'pgdata');
  const children = [];
  const secret = randomBytes(48).toString('base64url');
  const sign = role => {
    const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
    const body = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ role, iss: 'supabase', iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 14400 })}`;
    return `${body}.${createHmac('sha256', secret).update(body).digest('base64url')}`;
  };
  const anonKey = sign('anon'); const serviceKey = sign('service_role');
  let admin; let gateway; let pgStarted = false; let stopped = false;
  function child(binary, args, env, cwd = directory) {
    const process = spawn(binary, args, { cwd, env: { ...safeEnv(), ...env }, stdio: 'ignore' });
    children.push(process);
    return process;
  }
  async function waitFor(url, process) {
    const deadline = Date.now() + 30000;
    while (Date.now() < deadline) {
      if (process.exitCode !== null) throw new Error(`Local backend exited (${process.exitCode}) before readiness`);
      try { if ((await fetch(url, { signal: AbortSignal.timeout(500) })).ok) return; } catch { /* bounded startup */ }
      await delay(100);
    }
    throw new Error(`Local backend readiness timeout on port ${new URL(url).port}`);
  }
  async function stop() {
    if (stopped) return; stopped = true;
    if (gateway) { gateway.closeAllConnections(); await new Promise(resolve => gateway.close(resolve)); }
    for (const process of children.reverse()) {
      if (process.exitCode === null && process.signalCode === null) {
        const exited = once(process, 'exit'); process.kill('SIGTERM'); await exited;
      }
    }
    await admin?.end();
    if (pgStarted) execFileSync(path.join(postgresDirectory, 'pg_ctl'), ['-D', data, '-m', 'fast', '-w', 'stop'], { env: safeEnv(), stdio: 'ignore' });
    // Preserve evidence/data; never recursively remove a worktree or database here.
  }
  try {
    execFileSync(path.join(postgresDirectory, 'initdb'), ['-D', data, '-U', 'postgres', '-A', 'trust', '--no-locale', '--encoding=UTF8'], { env: safeEnv(), stdio: 'ignore' });
    execFileSync(path.join(postgresDirectory, 'pg_ctl'), ['-D', data, '-l', path.join(directory, 'postgres.log'), '-o', `-h 127.0.0.1 -p ${ports.postgres} -k ${directory}`, '-w', 'start'], { env: safeEnv(), stdio: 'ignore' });
    pgStarted = true;
    const bootstrap = new pg.Client({ host: '127.0.0.1', port: ports.postgres, user: 'postgres', database: 'postgres' });
    await bootstrap.connect();
    try { await bootstrap.query('CREATE DATABASE midas_ci'); } finally { await bootstrap.end(); }
    admin = new pg.Client({ host: '127.0.0.1', port: ports.postgres, user: 'postgres', database: 'midas_ci' });
    await admin.connect();
    await admin.query(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
      CREATE ROLE authenticator NOINHERIT LOGIN; GRANT anon, authenticated, service_role TO authenticator;
      CREATE SCHEMA auth; CREATE SCHEMA midas; CREATE PUBLICATION supabase_realtime;`);
    const auth = child(path.join(authDirectory, 'auth'), [], {
      GOTRUE_API_HOST: '127.0.0.1', PORT: String(ports.auth), API_EXTERNAL_URL: `http://127.0.0.1:${ports.gateway}/auth/v1`,
      GOTRUE_SITE_URL: `https://127.0.0.1:${ports.app}`, GOTRUE_DB_DRIVER: 'postgres',
      GOTRUE_DB_DATABASE_URL: `postgres://postgres@127.0.0.1:${ports.postgres}/midas_ci?sslmode=disable&search_path=auth`,
      GOTRUE_DB_NAMESPACE: 'auth', GOTRUE_DB_MAX_POOL_SIZE: '4', GOTRUE_JWT_SECRET: secret,
      GOTRUE_JWT_AUD: 'authenticated', GOTRUE_JWT_ADMIN_ROLES: 'service_role', GOTRUE_JWT_DEFAULT_GROUP_NAME: 'authenticated',
      GOTRUE_JWT_EXP: '120', GOTRUE_EXTERNAL_EMAIL_ENABLED: 'true', GOTRUE_MAILER_AUTOCONFIRM: 'true',
      GOTRUE_DISABLE_SIGNUP: allowSignup ? 'false' : 'true', GOTRUE_SECURITY_REFRESH_TOKEN_ROTATION_ENABLED: 'true',
      GOTRUE_SECURITY_REFRESH_TOKEN_REUSE_INTERVAL: '0', LOG_LEVEL: 'error',
    }, authDirectory);
    await waitFor(`http://127.0.0.1:${ports.auth}/health`, auth);
    // Auth's own versioned migrations created auth.users, uid(), role(), jwt().
    assert.equal((await admin.query("SELECT to_regprocedure('auth.uid()') IS NOT NULL AS ready")).rows[0].ready, true);
    await admin.query(await migration('001_initial_schema.sql'));
    const legacy = await readFile(path.join(root, 'schema.sql'), 'utf8');
    const profiles = legacy.match(/CREATE TABLE IF NOT EXISTS midas\.profiles \([\s\S]*?\n\);/);
    assert.ok(profiles, 'Canonical legacy profiles DDL required by migration 002');
    await admin.query(profiles[0]); // No legacy seeds, auth replacement or production identities.
    const migrations = ['002_exchange_connections_midas_schema.sql', '007_trade_execution_intents.sql',
      '008_security_hardening.sql', '010_paper_trade_atomic_quota.sql', '011_midas_m3_risk_hardening.sql',
      '20261011153000_atomic_paper_execution.sql', '20261011194000_atomic_paper_observation.sql', '20261012010000_paper_admission_guards.sql',
      '20261014180000_broker_connections_readonly.sql'];
    for (const name of migrations) await admin.query(await migration(name));
    await admin.query(await readFile(path.join(root, 'migrations/v7.0-entraide.sql'), 'utf8'));
    if (applyCorrections) {
      // Explicit additions only; no glob that could silently apply unrelated migrations.
      for (const name of ['20261013010000_authenticated_permissions.sql']) await admin.query(await migration(name));
    }
    await admin.query(`GRANT USAGE ON SCHEMA public, auth, midas TO anon, authenticated, service_role;
      GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO anon, authenticated, service_role;
      GRANT ALL ON ALL TABLES IN SCHEMA midas TO service_role;`);
    const rest = child(postgrestBinary, [], { PGRST_DB_URI: `postgres://authenticator@127.0.0.1:${ports.postgres}/midas_ci`,
      PGRST_DB_SCHEMAS: 'public,midas', PGRST_DB_ANON_ROLE: 'anon', PGRST_JWT_SECRET: secret,
      PGRST_DB_CONFIG: 'false', PGRST_SERVER_HOST: '127.0.0.1', PGRST_SERVER_PORT: String(ports.rest), PGRST_LOG_LEVEL: 'crit' });
    await waitFor(`http://127.0.0.1:${ports.rest}/`, rest);
    gateway = http.createServer((request, response) => {
      const origin = request.headers.origin;
      if (request.headers.host !== `127.0.0.1:${ports.gateway}` || (origin && origin !== `https://127.0.0.1:${ports.app}`)) { response.writeHead(403).end(); return; }
      if (origin) { response.setHeader('Access-Control-Allow-Origin', origin); response.setHeader('Vary', 'Origin'); }
      response.setHeader('Access-Control-Allow-Headers', 'authorization,apikey,content-type,x-client-info,x-supabase-api-version,prefer,accept-profile,content-profile,range');
      response.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,DELETE,OPTIONS');
      if (request.method === 'OPTIONS') { response.writeHead(204).end(); return; }
      const prefix = request.url?.startsWith('/auth/v1/') ? '/auth/v1' : request.url?.startsWith('/rest/v1/') ? '/rest/v1' : null;
      if (!prefix) { response.writeHead(404).end(); return; }
      const upstreamPort = prefix === '/auth/v1' ? ports.auth : ports.rest;
      const upstream = http.request({ hostname: '127.0.0.1', port: upstreamPort,
        method: request.method, path: request.url.slice(prefix.length), headers: { ...request.headers, host: `127.0.0.1:${upstreamPort}` } }, result => {
        response.writeHead(result.statusCode ?? 502, result.headers); result.pipe(response);
      });
      upstream.on('error', () => { if (!response.headersSent) response.writeHead(502); response.end(); });
      request.on('aborted', () => upstream.destroy()); request.pipe(upstream);
    });
    gateway.listen(ports.gateway, '127.0.0.1'); await once(gateway, 'listening');
    const request = async (resource, { token = anonKey, body, method = body ? 'POST' : 'GET', headers = {} } = {}) => {
      assert.ok(resource.startsWith('/auth/v1/') || resource.startsWith('/rest/v1/'));
      const response = await fetch(`http://127.0.0.1:${ports.gateway}${resource}`, { method, redirect: 'error', headers: {
        apikey: anonKey, authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...headers,
      }, ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(10000) });
      const text = await response.text();
      return { status: response.status, body: text ? JSON.parse(text) : null };
    };
    const users = [];
    for (const name of ['a', 'b']) {
      const credentials = { email: `${name}@midas-qa.invalid`, password: randomBytes(24).toString('base64url') };
      const result = await request('/auth/v1/admin/users', { token: serviceKey, body: { ...credentials, email_confirm: true } });
      assert.equal(result.status, 200, 'Real Auth admin user creation');
      users.push({ ...credentials, id: result.body.id });
    }
    const fixture = buildAuthenticatedHistoryFixture({ userAId: users[0].id, userBId: users[1].id });
    for (const profile of fixture.profiles) await admin.query('UPDATE public.profiles SET onboarding_completed=$2 WHERE id=$1', [profile.id, true]);
    for (const row of fixture.trades) {
      const keys = Object.keys(row);
      await admin.query(`INSERT INTO public.trades (${keys.map(key => `"${key}"`).join(',')}) VALUES (${keys.map((_, index) => `$${index + 1}`).join(',')})`, Object.values(row));
    }
    return { stop, admin, request, users, fixture, directory, anonKey, serviceKey,
      versions: { auth: authRelease.version, postgres: execFileSync(path.join(postgresDirectory, 'postgres'), ['--version'], { encoding: 'utf8' }).trim(),
        postgrest: execFileSync(postgrestBinary, ['--version'], { encoding: 'utf8' }).trim() }, migrations };
  } catch (error) { await stop(); throw error; }
}
