import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runReconciliationCycle } from './live-worker.mjs';

const fixedNow = new Date('2026-10-26T17:30:00.000Z');

test('successful reconciliation alone refreshes the live-worker heartbeat', async () => {
  const requests = [];
  const writes = [];
  await runReconciliationCycle({
    baseUrl: 'http://app:3000',
    timeoutMs: 1000,
    cronSecret: 'test-only',
    heartbeatPath: '/tmp/test-heartbeat',
    fetchImpl: async (url, options) => {
      requests.push({ url, authorization: options.headers.authorization, aborted: options.signal.aborted });
      return { ok: true, status: 200 };
    },
    writeHeartbeat: async (...args) => { writes.push(args); },
    now: () => fixedNow,
  });
  assert.deepEqual(requests, [{
    url: 'http://app:3000/api/cron/live-reconciliation',
    authorization: 'Bearer test-only',
    aborted: false,
  }]);
  assert.deepEqual(writes, [['/tmp/test-heartbeat', fixedNow.toISOString(), { mode: 0o600 }]]);
});

test('rejected and failed reconciliation attempts cannot claim a fresh heartbeat', async () => {
  for (const fetchImpl of [
    async () => ({ ok: false, status: 503 }),
    async () => { throw new Error('network unavailable'); },
  ]) {
    let writes = 0;
    await assert.rejects(runReconciliationCycle({
      baseUrl: 'http://app:3000',
      timeoutMs: 1000,
      cronSecret: 'test-only',
      heartbeatPath: '/tmp/test-heartbeat',
      fetchImpl,
      writeHeartbeat: async () => { writes++; },
      now: () => fixedNow,
    }));
    assert.equal(writes, 0);
  }
});

test('compose restarts the worker and declares health from a recent success heartbeat', () => {
  const compose = readFileSync(new URL('./compose.yaml', import.meta.url), 'utf8');
  const block = compose.slice(compose.indexOf('  live-worker:'), compose.indexOf('  analysis-worker:'));
  assert.match(block, /restart: unless-stopped/);
  assert.match(block, /midas-live-worker\.heartbeat/);
  assert.match(block, /age<60000/);
  assert.doesNotMatch(block, /\/proc\/1\/cmdline/);
  assert.match(block, /LIVE_TRADING_ENABLED: "false"/);
  assert.match(block, /NIYAMA_LIVE_EXECUTION: "DENIED"/);
});
