import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { EventEmitter } from 'node:events';
import { localRuntimeArgs, localRuntimeEnvironment } from './local-runtime.mjs';
import { localChildReadiness } from './local-https-readiness.mjs';
import { localRedirectHeaders, localTlsFixture } from './local-tls-fixture.mjs';

test('TLS fixture reuses its ephemeral public-key pin and never reaches the Next environment', () => {
  const environment = { PATH: process.env.PATH };
  const first = localTlsFixture(environment);
  const second = localTlsFixture(environment);
  assert.equal(first.spki, second.spki);
  assert.match(first.spki, /^[A-Za-z0-9+/]{43}=$/);
  assert.equal(localRuntimeEnvironment(environment).MIDAS_SYNTHETIC_TLS_FIXTURE, undefined);
  assert.throws(() => localTlsFixture({ MIDAS_SYNTHETIC_TLS_FIXTURE: '{}' }), /^Error: Invalid synthetic local TLS fixture$/);
});

test('TLS redirect translation changes only its exact upstream origin, preserving CSP', () => {
  const headers = { location: 'https://localhost:4611/login?error=missing_code#test',
    'content-security-policy': "default-src 'self'; upgrade-insecure-requests" };
  assert.deepEqual(localRedirectHeaders(headers), { ...headers,
    location: 'https://127.0.0.1:4612/login?error=missing_code#test' });
  assert.equal(headers.location, 'https://localhost:4611/login?error=missing_code#test');
  for (const location of ['/login', '//external.invalid/login', 'not a url',
    'https://external.invalid/login', 'https://localhost:4612/login', 'http://localhost:4611/login',
    'https://user@localhost:4611/login', 'https://user:pass@localhost:4611/login']) {
    const original = { ...headers, location };
    assert.equal(localRedirectHeaders(original), original);
  }
});

test('HTTPS proxy remains closed until its own Next child emits listening readiness', () => {
  const child = new EventEmitter();
  child.stdout = new EventEmitter();
  const readiness = localChildReadiness(child);
  assert.equal(readiness.isReady(), false);
  child.stdout.emit('data', Buffer.from('Next.js 16\nLocal: http://127.0.0.1:4611\n'));
  assert.equal(readiness.isReady(), false);
  child.stdout.emit('data', Buffer.from('✓ Ready '));
  assert.equal(readiness.isReady(), false);
  child.stdout.emit('data', Buffer.from('in 185ms\n'));
  assert.equal(readiness.isReady(), true);
  readiness.revoke();
  assert.equal(readiness.isReady(), false);
});

test('child failure, port collision and shutdown permanently revoke proxy readiness', () => {
  for (const readyFirst of [false, true]) for (const event of ['error', 'exit', 'stop']) {
    const child = new EventEmitter();
    child.stdout = new EventEmitter();
    const readiness = localChildReadiness(child);
    if (readyFirst) child.stdout.emit('data', Buffer.from('✓ Ready in 185ms\n'));
    if (event === 'stop') readiness.revoke();
    else child.emit(event, event === 'error' ? new Error('EADDRINUSE') : 1);
    assert.equal(readiness.isReady(), false);
    child.stdout.emit('data', Buffer.from('✓ Ready in 185ms\n'));
    assert.equal(readiness.isReady(), false);
  }
});

test('local proof never inherits credentials or arbitrary preload settings', () => {
  const env = localRuntimeEnvironment({ PATH: '/synthetic/bin', ANTHROPIC_API_KEY: 'parent-marker',
    SUPABASE_SERVICE_ROLE_KEY: 'parent-marker', NODE_OPTIONS: '--require /untrusted', DATABASE_URL: 'remote-marker' });
  assert.equal(env.PATH, '/synthetic/bin');
  assert.equal(JSON.stringify(env).includes('parent-marker'), false);
  assert.equal(JSON.stringify(env).includes('remote-marker'), false);
  assert.equal(env.ANTHROPIC_API_KEY, undefined);
  assert.equal(env.DATABASE_URL, undefined);
  assert.match(env.NODE_OPTIONS, /build-guard\.cjs/);
  assert.equal(env.SITE_URL, 'https://127.0.0.1:4612');
  assert.equal(new URL(env.NEXT_PUBLIC_SUPABASE_URL).hostname, '127.0.0.1');
  assert.equal(new URL(env.NEXT_PUBLIC_SUPABASE_URL).origin, env.SITE_URL);
  assert.equal(env.MIDAS_STAGING_HTTP, '1');
  assert.equal(env.MIDAS_E2E_ISOLATED, '1');
  assert.equal(env.SUPABASE_URL, 'http://127.0.0.1:4611');
  assert.equal(localRuntimeEnvironment({ SUPABASE_URL: 'https://auth.purama.dev' }).SUPABASE_URL, 'http://127.0.0.1:4611');
  assert.equal(localRuntimeEnvironment({ MIDAS_E2E_ISOLATED: '0', NEXT_PUBLIC_SUPABASE_URL: 'https://auth.purama.dev' }).MIDAS_E2E_ISOLATED, '1');
  assert.equal(localRuntimeEnvironment({ MIDAS_E2E_ISOLATED: '0', NEXT_PUBLIC_SUPABASE_URL: 'https://auth.purama.dev' }).NEXT_PUBLIC_SUPABASE_URL, 'https://127.0.0.1:4612');
});

test('only build/dev launchers grant their distinct narrowly scoped worker IPC flag', () => {
  assert.equal(localRuntimeEnvironment({ MIDAS_LOCAL_BUILD_IPC: '1' }).MIDAS_LOCAL_BUILD_IPC, '0');
  assert.equal(localRuntimeEnvironment({}, 'dev').MIDAS_LOCAL_BUILD_IPC, 'dev');
  assert.equal(localRuntimeEnvironment({}, 'build').MIDAS_LOCAL_BUILD_IPC, '1');
});

const guardSource = readFileSync(new URL('./build-guard.cjs', import.meta.url), 'utf8');
const worker = '/synthetic/.next/build/chunks/pool_entry-[turbopack-node]_transforms_postcss_ts_hash._.js';
function guardedWorker({ script = worker, port = '51234', mode = '1', extra = [] } = {}) {
  const calls = { socket: 0, fetch: 0 };
  class Socket { connect() { calls.socket += 1; return this; } }
  const modules = { 'node:fs': { promises: {} }, 'node:path': path, 'node:net': { Socket } };
  const context = vm.createContext({ URL, Buffer, __dirname: '/synthetic/tests/midasquota',
    process: { argv: ['node', script, port, ...extra], env: { MIDAS_LOCAL_BUILD_IPC: mode } },
    require: name => { assert.ok(Object.hasOwn(modules, name)); return modules[name]; },
    fetch: async () => { calls.fetch += 1; },
  });
  vm.runInContext(guardSource, context, { timeout: 1000 });
  return { Socket, context, calls };
}

test('PostCSS worker can connect once to its explicit parent IPC port', () => {
  const { Socket, calls } = guardedWorker();
  new Socket().connect({ host: '127.0.0.1', port: 51234 });
  assert.equal(calls.socket, 1);
  assert.throws(() => new Socket().connect({ host: '127.0.0.1', port: 51234 }), /disabled/);
});

test('dev IPC is one-shot and limited to the dev PostCSS worker, never the build worker', () => {
  const { Socket, calls } = guardedWorker({ mode: 'dev', script: worker.replace('/.next/', '/.next/dev/') });
  new Socket().connect({ host: '127.0.0.1', port: 51234 });
  assert.equal(calls.socket, 1);
  assert.throws(() => new Socket().connect({ host: '127.0.0.1', port: 51234 }), /disabled/);
  for (const config of [{ mode: 'dev' }, { script: worker.replace('/.next/', '/.next/dev/') }]) {
    assert.throws(() => new (guardedWorker(config).Socket)().connect({ host: '127.0.0.1', port: 51234 }), /disabled/);
  }
});

test('worker IPC authorization never opens other addresses, ports, sockets or fetch', async () => {
  const { Socket, context, calls } = guardedWorker();
  for (const options of [{ host: '127.0.0.1', port: 5432 }, { host: 'localhost', port: 51234 },
    { host: 'database.invalid', port: 51234 }, { port: 51234 }, { path: '/tmp/foreign.sock' }]) {
    assert.throws(() => new Socket().connect(options), /disabled/);
  }
  await assert.rejects(context.fetch('http://127.0.0.1:51234'), /disabled/);
  assert.deepEqual(calls, { socket: 0, fetch: 0 });
});

test('ordinary children and malformed or inherited IPC arguments fail closed', () => {
  for (const config of [{ mode: '0' }, { script: '/foreign/.next/build/chunks/' + path.basename(worker) },
    { script: '/synthetic/.next/build/chunks/ordinary.js' }, { port: '51234junk' },
    { port: '65536' }, { port: '80' }, { extra: ['unexpected'] }]) {
    const { Socket, calls } = guardedWorker(config);
    assert.throws(() => new Socket().connect({ host: '127.0.0.1', port: 51234 }), /disabled/);
    assert.equal(calls.socket, 0);
  }
});

test('local proof binds to loopback with an explicit port and no shell', () => {
  assert.deepEqual(localRuntimeArgs(['dev', '4611']), ['dev', '--hostname', '127.0.0.1', '--port', '4611']);
  assert.deepEqual(localRuntimeArgs(['start']), ['start', '--hostname', '127.0.0.1', '--port', '4611']);
  assert.deepEqual(localRuntimeArgs(['build']), ['build']);
  for (const args of [[], ['deploy'], ['dev', '0'], ['dev', '5432'], ['dev', '4618'], ['dev', '65536'], ['dev', '4611;echo'], ['dev', '4611', 'extra']]) {
    assert.throws(() => localRuntimeArgs(args));
  }
});
