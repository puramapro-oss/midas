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
import { randomBytes, createHash } from 'node:crypto';
import { startBackend, assertFreePorts } from './backend.mjs';
import { localRuntimeEnvironment } from '../midasquota/local-runtime.mjs';
import { localChildReadiness } from '../midasquota/local-https-readiness.mjs';
import { localRedirectHeaders, localTlsFixture } from '../midasquota/local-tls-fixture.mjs';
import { browserAcceptance } from './browser-acceptance.mjs';
import { startValkey } from './valkey.mjs';
import market from './market-fixture.cjs';
import { responseBarrier } from './response-barrier.mjs';
import { authObserver } from './auth-observer.mjs';
import positiveFixture from '../../audits/midas-t4-20261012/positive-backtest-c6d1764/fixture.json' with { type: 'json' };
import { historicalFixtureResponse } from '../../audits/midas-t4-20261012/positive-backtest-c6d1764/history-response.mjs';
import { backtestFaultResponse } from '../../audits/midas-t4-20261012/bt-faults-626a02c/cases.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
assert.ok(process.argv.slice(2).every(value => value === '--dev' || value === '--serve'), 'Only optional --dev and --serve supported');
const development = process.argv.includes('--dev');
const persistent = process.argv.includes('--serve');
const localDemoAccount = Object.freeze({ email: 'demo-pro@midas-qa.invalid', password: 'MIDAS-local-demo-only-2026!' });
await assertFreePorts([4611, 4612]);
const backend = await startBackend({ authDirectory: process.env.MIDAS_AUTH_DIRECTORY, allowSignup: persistent });
const caPath = path.join(backend.directory, 'local-public-ca.pem');
const report = { startedAt: new Date().toISOString(), sha: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim(),
  dirty: Boolean(execFileSync('git', ['status', '--porcelain'], { cwd: root, encoding: 'utf8' }).trim()),
  mode: persistent ? 'persistent-isolated-development' : development ? 'development-not-build-proof' : 'production', node: process.version, versions: backend.versions,
  migrations: [...backend.migrations, 'migrations/v7.0-entraide.sql', '20261013010000_authenticated_permissions.sql'], projects: [], upstreamErrors: [] };
const candidates = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], { cwd: root, encoding: 'utf8' }).split('\0');
report.inputs = {};
for (const file of [...new Set(candidates)].filter(file => /^(src|tests|test|public|supabase|migrations)\//.test(file) || /^(package(-lock)?\.json|.*\.config\.[cm]?[jt]s|tsconfig\.json)$/.test(file) || /^audits\/.*\.(mjs|cjs|json)$/.test(file) && !file.includes('integrated-gates/')).sort()) {
  if (file.split('/').some(part => part.startsWith('.env'))) continue;
  report.inputs[file] = createHash('sha256').update(await readFile(path.join(root, file))).digest('hex');
}
const serviceMarker = 'midas-synthetic-service-' + randomBytes(16).toString('hex');
const environment = mode => ({ ...localRuntimeEnvironment(process.env, mode), MIDAS_LOCAL_AUTH: '1',
  MIDAS_LOCAL_MARKET_FIXTURES: '1', UPSTASH_REDIS_REST_URL: 'https://127.0.0.1:4612/redis',
  NEXT_PUBLIC_SUPABASE_URL: 'https://127.0.0.1:4612', NEXT_PUBLIC_SUPABASE_ANON_KEY: backend.anonKey,
  SUPABASE_SERVICE_ROLE_KEY: mode === 'build' ? serviceMarker : backend.serviceKey, NODE_EXTRA_CA_CERTS: caPath });
const sensitive = [backend.anonKey, backend.serviceKey, ...backend.users.map(user => user.password)];
const sanitize = value => sensitive.reduce((value, secret) => value.replaceAll(secret, '[ephemeral-redacted]'), String(value))
  .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[jwt-redacted]');
let child; let server; let logs = ''; let readiness; let redis;
const fixtures = { mode: 'available', reads: [], btFaults: { version: 1, mode: null, reads: [] },
  clientBuild: { released: !report.dirty && !development, sha: report.sha, expectedSha: report.sha,
    marker: serviceMarker, markerInjected: !development, staticDirectory: path.join(root, '.next/static') } };
const barrier = responseBarrier();
const authDiagnostics = authObserver();
function launch(command) {
  const args = ['node_modules/next/dist/bin/next', command,
    ...(command === 'build' ? [] : ['--hostname', '127.0.0.1', '--port', '4611'])];
  const process = spawn(globalThis.process.execPath, args, { cwd: root, env: environment(command), stdio: ['ignore', 'pipe', 'pipe'] });
  for (const stream of [process.stdout, process.stderr]) stream.on('data', value => { logs += sanitize(value); });
  return process;
}
try {
  redis = await startValkey(process.env.MIDAS_VALKEY_DIRECTORY, backend.directory);
  report.versions.valkey = redis.version;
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
  server = https.createServer({ key: tls.key, cert: tls.cert }, async (request, response) => {
    if (request.headers.host !== '127.0.0.1:4612' || !request.url?.startsWith('/') || request.url.startsWith('//')) { response.writeHead(400).end(); return; }
    if (request.url === '/redis' || request.url === '/redis/pipeline') { void redis.handle(request, response); return; }
    if (request.url.startsWith('/market-fixture/')) {
      if (request.method !== 'GET') { response.writeHead(405).end(); return; }
      const url = market.marketFixtureURL(request.url);
      if (!url) { response.writeHead(404).end(); return; }
      if (url.pathname === '/api/v3/klines' && fixtures.btFaults.mode !== null) {
        const abort = new AbortController();
        const closed = () => { if (!response.writableEnded) abort.abort(new Error('LOCAL_TRANSPORT_CLOSED')); };
        response.once('close', closed);
        const read = { mode: fixtures.btFaults.mode, path: url.pathname, status: null };
        fixtures.btFaults.reads.push(read);
        try {
          const raw = await backtestFaultResponse(url, { method: 'GET', signal: abort.signal }, read.mode);
          read.status = raw?.status ?? 404;
          if (!response.destroyed) response.writeHead(read.status, raw ? Object.fromEntries(raw.headers) : {}).end(raw ? await raw.text() : '');
        } catch (error) {
          read.error = abort.signal.aborted ? 'TRANSPORT_ABORTED' : 'FIXTURE_FAILURE';
          if (!response.destroyed) response.writeHead(500).end();
          if (!abort.signal.aborted) report.upstreamErrors.push({ path: url.pathname, code: read.error });
        } finally { response.off('close', closed); }
        return;
      }
      let result;
      if (fixtures.mode === 'positive' && url.origin === 'https://api.binance.com') {
        try {
          const pinned = historicalFixtureResponse(url, { method: request.method }, positiveFixture);
          result = pinned ? { status: pinned.status, body: await pinned.json() } : null;
        } catch { result = { status: 400, body: { code: 'PINNED_FIXTURE_MISMATCH' } }; }
      } else result = market.marketFixture(url, Date.now(), fixtures.mode);
      fixtures.reads.push({ ...market.marketFixtureProvenance(url), path: url.pathname, query: url.search,
        mode: fixtures.mode, status: result?.status ?? 404 });
      response.writeHead(result?.status ?? 404, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(result?.body ?? null)); return;
    }
    const isBackend = request.url.startsWith('/auth/v1/') || request.url.startsWith('/rest/v1/');
    if (!isBackend && !readiness?.isReady()) { response.writeHead(503).end(); return; }
    const observeAuth = authDiagnostics.request(request);
    const upstream = http.request({ hostname: '127.0.0.1', port: isBackend ? 4643 : 4611, method: request.method,
      path: request.url, headers: { ...request.headers, ...(isBackend ? { host: '127.0.0.1:4643' } : {}),
        'x-forwarded-proto': 'https', 'x-forwarded-host': '127.0.0.1:4612' } }, result => {
      const headers = localRedirectHeaders(result.headers);
      observeAuth(result);
      if (barrier.intercept(request, response, result, headers)) return;
      response.writeHead(result.statusCode ?? 502, headers); result.pipe(response);
    });
    upstream.on('error', error => {
      report.upstreamErrors.push({ path: new URL(request.url, 'https://127.0.0.1:4612').pathname, code: error.code ?? 'UNKNOWN', at: new Date().toISOString() });
      if (!response.headersSent) response.writeHead(502); response.end();
    });
    request.on('aborted', () => upstream.destroy()); request.pipe(upstream);
  });
  server.listen(4612, '127.0.0.1'); await once(server, 'listening');
  child = launch(development ? 'dev' : 'start'); readiness = localChildReadiness(child);
  const deadline = Date.now() + 60000;
  while (!readiness.isReady() && Date.now() < deadline && child.exitCode === null) await delay(100);
  assert.equal(readiness.isReady(), true, 'Owned app readiness');
  if (persistent) {
    const created = await backend.request('/auth/v1/admin/users', { token: backend.serviceKey,
      body: { ...localDemoAccount, email_confirm: true, user_metadata: { full_name: 'Démo locale MIDAS' } } });
    assert.equal(created.status, 200, 'Persistent local demo account creation');
    await backend.admin.query("UPDATE public.profiles SET plan='pro',role='user',onboarding_completed=true WHERE id=$1", [created.body.id]);
    await backend.admin.query('INSERT INTO public.trading_settings(user_id) VALUES($1) ON CONFLICT (user_id) DO NOTHING', [created.body.id]);
    const receipt = path.join(backend.directory, 'persistent-runtime.json');
    await writeFile(receipt, JSON.stringify({ url: 'https://127.0.0.1:4612/', sha: report.sha,
      backend: { kind: 'isolated-loopback', directory: backend.directory, signup: true },
      account: { email: localDemoAccount.email, password: localDemoAccount.password, fixture: 'public-synthetic-local-only', plan: 'pro' } }, null, 2) + '\n',
    { flag: 'wx', mode: 0o600 });
    report.runtimeReady = true;
    console.log(JSON.stringify({ ready: true, url: 'https://127.0.0.1:4612/', receipt,
      account: { ...localDemoAccount, fixture: 'public-synthetic-local-only' } }));
    await new Promise(resolve => {
      process.once('SIGINT', resolve);
      process.once('SIGTERM', resolve);
    });
  } else {
    await browserAcceptance({ backend, tls, report, fixtures, redis, barrier });
    assert.ok(!authDiagnostics.events.some(event => event.errorCode === 'refresh_token_already_used'), 'Auth refresh-token reuse error is never an expected/filtered error');
    assert.ok(!authDiagnostics.events.some(event => event.path.startsWith('/api/') && event.path !== '/api/auth/callback' && event.setCookie?.refresh), 'API responses must not overwrite the browser-owned Auth session');
    assert.equal(redis.stats.rejectedRequests, 0, 'No unsupported Redis operation');
    assert.ok(redis.stats.errors.every(error => error.command.toLowerCase() === 'evalsha' && /NOSCRIPT/.test(error.message)), 'Only native initial script-cache miss may recover via EVAL');
  }
  report.passed = true;
} catch (error) {
  report.passed = false; report.failure = sanitize(error.stack ?? error.message);
  console.error(sanitize(error.message)); process.exitCode = 1;
} finally {
  readiness?.revoke();
  if (child?.exitCode === null && child?.signalCode === null) { const exited = once(child, 'exit'); child.kill('SIGTERM'); await exited; }
  if (server) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
  await backend.stop();
  await redis?.stop();
  report.syntheticMarket = fixtures;
  report.responseBarriers = barrier.observations;
  report.backtestRequests = barrier.requests;
  report.realValkey = redis?.stats;
  report.authDiagnostics = authDiagnostics.events;
  await writeFile(path.join(backend.directory, 'next.log'), logs, { flag: 'wx', mode: 0o600 });
  await writeFile(path.join(backend.directory, 'report.json'), sanitize(JSON.stringify(report, null, 2)) + '\n', { flag: 'wx' });
  console.log(JSON.stringify({ passed: report.passed, report: path.join(backend.directory, 'report.json'), log: path.join(backend.directory, 'next.log') }));
}
