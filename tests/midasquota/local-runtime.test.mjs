import test from 'node:test';
import assert from 'node:assert/strict';
import { localRuntimeArgs, localRuntimeEnvironment } from './local-runtime.mjs';

test('local proof never inherits credentials or arbitrary preload settings', () => {
  const env = localRuntimeEnvironment({ PATH: '/synthetic/bin', ANTHROPIC_API_KEY: 'parent-marker',
    SUPABASE_SERVICE_ROLE_KEY: 'parent-marker', NODE_OPTIONS: '--require /untrusted', DATABASE_URL: 'remote-marker' });
  assert.equal(env.PATH, '/synthetic/bin');
  assert.equal(JSON.stringify(env).includes('parent-marker'), false);
  assert.equal(JSON.stringify(env).includes('remote-marker'), false);
  assert.equal(env.ANTHROPIC_API_KEY, undefined);
  assert.equal(env.DATABASE_URL, undefined);
  assert.match(env.NODE_OPTIONS, /build-guard\.cjs/);
  assert.equal(new URL(env.NEXT_PUBLIC_SUPABASE_URL).hostname, '127.0.0.1');
});

test('local proof binds to loopback with an explicit port and no shell', () => {
  assert.deepEqual(localRuntimeArgs(['dev', '4611']), ['dev', '--hostname', '127.0.0.1', '--port', '4611']);
  assert.deepEqual(localRuntimeArgs(['start']), ['start', '--hostname', '127.0.0.1', '--port', '4611']);
  assert.deepEqual(localRuntimeArgs(['build']), ['build']);
  for (const args of [[], ['deploy'], ['dev', '0'], ['dev', '5432'], ['dev', '4618'], ['dev', '65536'], ['dev', '4611;echo'], ['dev', '4611', 'extra']]) {
    assert.throws(() => localRuntimeArgs(args));
  }
});
