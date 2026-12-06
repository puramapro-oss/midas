import assert from 'node:assert/strict';
import test from 'node:test';
import { collectSnapshot, hostMetrics, probeHttp, runSupervisor, validateRuntimeConfig, verifyDependencies } from './supervision-runtime.mjs';
import { AGENT_NAMES } from './supervision-core.mjs';

const config = {
  stateFile: '/tmp/midas-supervision-state.json', diskPath: '/', intervalMs: 1_000, timeoutMs: 100,
  serviceProbes: [{ name: 'app', url: 'http://app:3000/api/status' }],
};

function state() {
  const now = new Date().toISOString();
  return {
    agents: AGENT_NAMES.map(name => ({ name, status: 'healthy', observedAt: now, latencyMs: 10 })),
    providers: [{ name: 'kraken', configured: true, reachable: true, authenticated: true, quoteObservedAt: now, latencyMs: 20 }],
    positions: { status: 'healthy', observedAt: now, count: 0, source: 'paper-db' },
    orders: { status: 'healthy', observedAt: now, count: 0, source: 'paper-db' },
    reconciliation: { status: 'healthy', observedAt: now, lastCompletedAt: now, pendingCount: 0,
      failedCount: 0, source: 'paper-db' },
    queues: [{ name: 'analysis', observedAt: now, depth: 0, oldestMessageAgeMs: 0, deadLetterDepth: 0, consumerCount: 1 }],
    circuitBreakers: [{ name: 'market-data', state: 'closed', observedAt: now, failureCount: 0 }],
    backups: [{ name: 'daily', createdAt: now, checksumVerified: true, restoreTestedAt: now }],
    dependencies: [{ name: 'node', expected: '24', actual: '24', ok: true }],
  };
}

test('runtime configuration refuses secrets and unsafe remote HTTP probes', () => {
  assert.throws(() => validateRuntimeConfig({ ...config, serviceProbes: [] }), /at least one service probe/);
  assert.throws(() => validateRuntimeConfig({ ...config, apiToken: 'forbidden' }), /sensitive keys/);
  assert.throws(() => validateRuntimeConfig({ ...config, serviceProbes: [{ name: 'x', url: 'http://example.com' }] }), /HTTPS/);
  assert.throws(() => validateRuntimeConfig({ ...config, serviceProbes: [{ name: 'x', url: 'https://u:p@example.com' }] }), /credentials/);
  assert.equal(validateRuntimeConfig(config).serviceProbes[0].url, 'http://app:3000/api/status');
});

test('HTTP probes are GET-only, bounded and discard response bodies', async () => {
  let request;
  let cancelled = false;
  const result = await probeHttp({ name: 'app', url: 'https://midas.invalid/status', critical: true }, 100,
    async (url, options) => { request = { url, options }; return { ok: true, status: 200, body: { cancel: async () => { cancelled = true; } } }; });
  assert.equal(request.options.method, 'GET');
  assert.equal(request.options.redirect, 'error');
  assert.equal(cancelled, true);
  assert.equal(result.status, 'healthy');
});

test('host metrics stay bounded and expose CPU, RAM, disk and network evidence', async () => {
  const result = await hostMetrics('/', {
    os: { cpus: () => [{}, {}], loadavg: () => [1, 0, 0], totalmem: () => 100, freemem: () => 25 },
    statfs: async () => ({ blocks: 100n, bavail: 10n, bsize: 1n }),
    readFile: async () => 'Inter-| Receive\n face |bytes\n eth0: 100 0 2 0 0 0 0 0 200 0 3 0 0 0 0 0\n',
  });
  assert.equal(result.cpuPercent, 50);
  assert.equal(result.memoryPercent, 75);
  assert.equal(result.diskPercent, 90);
  assert.deepEqual(result.network, { rxBytes: 100, txBytes: 200, errors: 5 });
});

test('dependency verification checks runtime identity and presence without executing commands', async () => {
  const checks = await verifyDependencies([
    { name: 'node', kind: 'node_major', expected: '24' },
    { name: 'platform', kind: 'platform', expected: 'linux' },
    { name: 'release', kind: 'file', expected: 'present', path: '/release' },
  ], { versions: { node: '24.11.0' }, platform: 'linux', lstat: async () => ({ isFile: () => false, isDirectory: () => true }) });
  assert.equal(checks.every(row => row.ok), true);
});

test('collector merges read-only service probes with sanitized state evidence', async () => {
  const validated = validateRuntimeConfig(config);
  const snapshot = await collectSnapshot(validated, {
    readFile: async path => path === config.stateFile ? JSON.stringify(state()) : '',
    fetch: async () => ({ ok: true, status: 200, body: { cancel: async () => {} } }),
    os: { cpus: () => [{}], loadavg: () => [0], totalmem: () => 100, freemem: () => 80 },
    statfs: async () => ({ blocks: 100n, bavail: 80n, bsize: 1n }),
  });
  assert.equal(snapshot.services[0].name, 'app');
  assert.equal(snapshot.providers[0].name, 'kraken');
  assert.equal(snapshot.agents.length, 6);
  assert.equal(snapshot.financialActions, 'forbidden');
  assert.equal(snapshot.readiness.state, 'NOT_READY');
  assert.ok(snapshot.readiness.reasons.includes('service_not_ready:watchdog'));
});

test('collector survives a provider probe failure as an observable down state', async () => {
  const validated = validateRuntimeConfig(config);
  const snapshot = await collectSnapshot(validated, {
    readFile: async path => path === config.stateFile ? JSON.stringify(state()) : '',
    fetch: async () => { throw new Error('simulated outage'); },
    os: { cpus: () => [{}], loadavg: () => [0], totalmem: () => 100, freemem: () => 80 },
    statfs: async () => ({ blocks: 100n, bavail: 80n, bsize: 1n }),
  });
  assert.equal(snapshot.services[0].status, 'down');
  assert.equal(snapshot.status, 'down');
});

test('collector keeps consecutive failure evidence and resets it after recovery', async () => {
  const validated = validateRuntimeConfig(config);
  const failures = new Map();
  let online = false;
  const adapters = {
    readFile: async path => path === config.stateFile ? JSON.stringify(state()) : '',
    fetch: async () => { if (!online) throw new Error('simulated outage'); return { ok: true, status: 200, body: { cancel: async () => {} } }; },
    os: { cpus: () => [{}], loadavg: () => [0], totalmem: () => 100, freemem: () => 80 },
    statfs: async () => ({ blocks: 100n, bavail: 80n, bsize: 1n }),
  };
  assert.equal((await collectSnapshot(validated, adapters, failures)).services[0].consecutiveFailures, 1);
  assert.equal((await collectSnapshot(validated, adapters, failures)).services[0].consecutiveFailures, 2);
  online = true;
  assert.equal((await collectSnapshot(validated, adapters, failures)).services[0].consecutiveFailures, 0);
});

test('one-shot supervisor emits structured evidence and exits without installing a worker', async () => {
  const lines = [];
  await runSupervisor(validateRuntimeConfig(config), {
    once: true,
    write: line => lines.push(JSON.parse(line)),
    adapters: {
      readFile: async path => path === config.stateFile ? JSON.stringify(state()) : '',
      fetch: async () => ({ ok: true, status: 200, body: { cancel: async () => {} } }),
      os: { cpus: () => [{}], loadavg: () => [0], totalmem: () => 100, freemem: () => 80 },
      statfs: async () => ({ blocks: 100n, bavail: 80n, bsize: 1n }),
    },
  });
  assert.equal(lines[0].event, 'snapshot');
  assert.equal(lines[0].snapshot.financialActions, 'forbidden');
  assert.equal(lines.some(line => line.event === 'collector_failure'), false);
});

test('one-shot supervisor fails closed after a collector crash and a fresh restart recovers', async () => {
  const validated = validateRuntimeConfig(config);
  const crashed = [];
  await runSupervisor(validated, {
    once: true,
    write: line => crashed.push(JSON.parse(line)),
    adapters: { readFile: async () => { throw new Error('simulated collector crash'); } },
  });
  assert.deepEqual(crashed.map(line => line.event), ['collector_failure']);
  assert.equal(crashed[0].financialActions, 'forbidden');
  assert.equal(crashed[0].automaticRestarts, 'forbidden');

  const restarted = [];
  await runSupervisor(validated, {
    once: true,
    write: line => restarted.push(JSON.parse(line)),
    adapters: {
      readFile: async path => path === config.stateFile ? JSON.stringify(state()) : '',
      fetch: async () => ({ ok: true, status: 200, body: { cancel: async () => {} } }),
      os: { cpus: () => [{}], loadavg: () => [0], totalmem: () => 100, freemem: () => 80 },
      statfs: async () => ({ blocks: 100n, bavail: 80n, bsize: 1n }),
    },
  });
  assert.deepEqual(restarted.map(line => line.event), ['snapshot']);
  assert.equal(restarted[0].snapshot.financialActions, 'forbidden');
});
