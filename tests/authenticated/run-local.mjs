// T1-owned orchestration. One build, then one browser at a time. No .env files.
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { writeFile, readFile } from 'node:fs/promises';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startBackend, assertFreePorts } from './backend.mjs';
import { localRuntimeEnvironment } from '../midasquota/local-runtime.mjs';
import { localChildReadiness } from '../midasquota/local-https-readiness.mjs';
import { localRedirectHeaders, localTlsFixture } from '../midasquota/local-tls-fixture.mjs';
import { browserAcceptance } from './browser-acceptance.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
assert.ok(process.argv.slice(2).every(value => value === '--dev'), 'Only optional --dev supported');
const development = process.argv.includes('--dev');
await assertFreePorts([4611, 4612]);
const backend = await startBackend({ authDirectory: process.env.MIDAS_AUTH_DIRECTORY });
const caPath = path.join(backend.directory, 'local-public-ca.pem');
const report = { startedAt: new Date().toISOString(), sha: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim(),
  dirty: Boolean(execFileSync('git', ['status', '--porcelain'], { cwd: root, encoding: 'utf8' }).trim()),
  mode: development ? 'development-not-build-proof' : 'production', node: process.version, versions: backend.versions,
  migrations: [...backend.migrations, 'migrations/v7.0-entraide.sql', '20261013010000_authenticated_permissions.sql'], projects: [] };
const environment = mode => ({ ...localRuntimeEnvironment(process.env, mode), MIDAS_LOCAL_AUTH: '1',
  NEXT_PUBLIC_SUPABASE_URL: 'https://127.0.0.1:4612', NEXT_PUBLIC_SUPABASE_ANON_KEY: backend.anonKey,
  SUPABASE_SERVICE_ROLE_KEY: backend.serviceKey, NODE_EXTRA_CA_CERTS: caPath });
const sensitive = [backend.anonKey, backend.serviceKey, ...backend.users.map(user => user.password)];
const sanitize = value => sensitive.reduce((value, secret) => value.replaceAll(secret, '[ephemeral-redacted]'), String(value))
  .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[jwt-redacted]');
let child; let server; let logs = ''; let readiness;
function launch(command) {
  const args = ['node_modules/next/dist/bin/next', command, ...(command === 'build' ? [] : ['--hostname', '127.0.0.1', '--port', '4611'])];
  const process = spawn(globalThis.process.execPath, args, { cwd: root, env: environment(command), stdio: ['ignore', 'pipe', 'pipe'] });
  for (const stream of [process.stdout, process.stderr]) stream.on('data', value => { logs += sanitize(value); });
  return process;
}
try {
  const tls = localTlsFixture({ PATH: process.env.PATH });
  await writeFile(caPath, tls.cert, { flag: 'wx', mode: 0o600 });
  console.log('LOCAL_AUTH_BACKEND_READY');
  if (!development) {
    console.log('LOCAL_AUTH_BUILD_START');
    child = launch('build'); const [code] = await once(child, 'exit');
    assert.equal(code, 0, 'Production build failed; see sanitized next.log');
    report.buildId = (await readFile(path.join(root, '.next/BUILD_ID'), 'utf8')).trim();
    console.log('LOCAL_AUTH_BUILD_PASS');
  }
  server = https.createServer({ key: tls.key, cert: tls.cert }, (request, response) => {
    if (request.headers.host !== '127.0.0.1:4612' || !request.url?.startsWith('/') || request.url.startsWith('//')) { response.writeHead(400).end(); return; }
    const isBackend = request.url.startsWith('/auth/v1/') || request.url.startsWith('/rest/v1/');
    if (!isBackend && !readiness?.isReady()) { response.writeHead(503).end(); return; }
    const upstream = http.request({ hostname: '127.0.0.1', port: isBackend ? 4643 : 4611, method: request.method,
      path: request.url, headers: { ...request.headers, ...(isBackend ? { host: '127.0.0.1:4643' } : {}),
        'x-forwarded-proto': 'https', 'x-forwarded-host': '127.0.0.1:4612' } }, result => {
      response.writeHead(result.statusCode ?? 502, localRedirectHeaders(result.headers)); result.pipe(response);
    });
    upstream.on('error', () => { if (!response.headersSent) response.writeHead(502); response.end(); });
    request.on('aborted', () => upstream.destroy()); request.pipe(upstream);
  });
  server.listen(4612, '127.0.0.1'); await once(server, 'listening');
  child = launch(development ? 'dev' : 'start'); readiness = localChildReadiness(child);
  const deadline = Date.now() + 60000;
  while (!readiness.isReady() && Date.now() < deadline && child.exitCode === null) await delay(100);
  assert.equal(readiness.isReady(), true, 'Owned app readiness');
  await browserAcceptance({ backend, tls, report });
  report.passed = true;
} catch (error) {
  report.passed = false; report.failure = sanitize(error.stack ?? error.message);
  console.error(sanitize(error.message)); process.exitCode = 1;
} finally {
  readiness?.revoke();
  if (child?.exitCode === null && child?.signalCode === null) { const exited = once(child, 'exit'); child.kill('SIGTERM'); await exited; }
  if (server) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
  await backend.stop();
  await writeFile(path.join(backend.directory, 'next.log'), logs, { flag: 'wx', mode: 0o600 });
  await writeFile(path.join(backend.directory, 'report.json'), sanitize(JSON.stringify(report, null, 2)) + '\n', { flag: 'wx' });
  console.log(JSON.stringify({ passed: report.passed, report: path.join(backend.directory, 'report.json'), log: path.join(backend.directory, 'next.log') }));
}
