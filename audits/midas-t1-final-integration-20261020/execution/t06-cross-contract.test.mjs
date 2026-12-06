import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { test } from 'node:test';

const T1 = '2f604d31cf6039a602da022ebc089adb30e04082';
const T06 = '6a344f7975d45bba593c211232b2918d21f44c0f';
const PRODUCT = 'c20377588963bfc31d8891913b07ded30f58e7b3';
const source = (commit, path) => execFileSync('git', ['show', `${commit}:${path}`], { encoding: 'utf8' });
const url = text => `data:text/javascript;base64,${Buffer.from(text).toString('base64')}`;
const evaluatorPath = 'deploy/ovh/supervision-evaluators.mjs';
const corePath = 'deploy/ovh/supervision-core.mjs';
const evaluator = source(T06, evaluatorPath);
const originalCore = source(T06, corePath);
assert.equal(originalCore.split("'./supervision-evaluators.mjs'").length, 2);
const coreUrl = url(originalCore.replace("'./supervision-evaluators.mjs'", JSON.stringify(url(evaluator))));
const originalAdapter = source(T1, 'deploy/ovh/watchdog-supervision.mjs');
assert.equal(originalAdapter.split("'./supervision-core.mjs'").length, 2);
const adapterUrl = url(originalAdapter.replace("'./supervision-core.mjs'", JSON.stringify(coreUrl)));
// Only import rewiring occurs in memory; source files and behavior are unchanged.
const originalFetch = globalThis.fetch;
let fetchCalls = 0;
globalThis.fetch = () => { fetchCalls++; throw new Error('NETWORK_FORBIDDEN_IN_CROSS_CONTRACT'); };
const core = await import(coreUrl);
const adapter = await import(adapterUrl);
const observedAt = '2026-10-20T20:45:00.000Z';
const paths = ['/api/status', '/api/cron/broker-readiness', '/api/cron/reconciliation', '/api/cron/live-reconciliation'];
const probes = () => paths.map(path => ({ path, ok: true, latencyMs: 20 }));
const input = () => ({ observedAt, services: probes().map(row => ({ name: row.path, status: 'healthy', latencyMs: row.latencyMs, checkedAt: observedAt })) });

function guard(summary) {
  assert.equal(summary.scope, 'endpoint_observations_only');
  assert.equal(summary.fullQualification, false);
  assert.equal(summary.financialActions, 'forbidden');
  assert.equal(summary.automaticRestarts, 'forbidden');
  assert.equal(Object.hasOwn(summary, 'readiness'), false);
}

test('exact owner product blobs match released head; imported schema is v2', () => {
  for (const path of [corePath, evaluatorPath, 'deploy/ovh/supervision-state.schema.json']) {
    assert.equal(source(T06, path), source(PRODUCT, path));
  }
  const summary = adapter.summarizeWatchdogChecks(probes(), observedAt);
  assert.equal(summary.schema, 'midas.supervision.v2');
  assert.equal(summary.state, 'healthy');
  assert.equal(summary.services.length, 4);
  guard(summary);
});

test('missing, duplicate, failed and slow endpoint probes remain degraded under v2', () => {
  const cases = [probes().slice(1), [...probes(), probes()[0]], probes().map((x, i) => i === 0 ? { ...x, ok: false } : x), probes().map((x, i) => i === 0 ? { ...x, latencyMs: 1501 } : x)];
  for (const rows of cases) { const summary = adapter.summarizeWatchdogChecks(rows, observedAt); assert.equal(summary.state, 'degraded'); guard(summary); }
});

test('malformed latency and timestamp cannot become healthy with the new dependency', () => {
  for (const latencyMs of [-1, Infinity, NaN, undefined, '20']) {
    const summary = adapter.summarizeWatchdogChecks(probes().map((x, i) => i === 0 ? { ...x, latencyMs } : x), observedAt);
    assert.equal(summary.state, 'degraded'); guard(summary);
  }
  const summary = adapter.summarizeWatchdogChecks(probes(), 'not-a-time');
  assert.equal(summary.state, 'degraded'); guard(summary);
});

test('four healthy probes do not manufacture orders or reconciliation evidence', () => {
  const snapshot = core.buildSupervisionSnapshot(input());
  assert.equal(snapshot.orders.status, 'unknown');
  assert.equal(snapshot.orders.count, null);
  assert.equal(snapshot.orders.source, null);
  assert.equal(snapshot.reconciliation.status, 'unknown');
  assert.equal(snapshot.reconciliation.pendingCount, null);
  assert.equal(snapshot.reconciliation.failedCount, null);
  assert.equal(snapshot.readiness.ready, false);
  assert.equal(snapshot.readiness.state, 'NOT_READY');
  assert.ok(snapshot.readiness.reasons.includes('orders_not_ready'));
  assert.ok(snapshot.readiness.reasons.includes('reconciliation_not_ready'));
  assert.equal(snapshot.financialActions, 'forbidden');
  assert.equal(snapshot.automaticRestarts, 'forbidden');
  assert.deepEqual(snapshot.nonFinancialRecovery, []);
});

test('future evidence remains unknown and old evidence degraded, without fabricated completion', () => {
  for (const [time, expected] of [['2026-10-20T20:46:00.000Z', 'unknown'], ['2026-10-20T20:30:00.000Z', 'degraded']]) {
    const snapshot = core.buildSupervisionSnapshot({ ...input(), orders: { status: 'healthy', observedAt: time, count: 0, source: 'fixture' }, reconciliation: { status: 'healthy', observedAt: time, lastCompletedAt: time, pendingCount: 0, failedCount: 0, source: 'fixture' } });
    assert.equal(snapshot.orders.status, expected);
    assert.equal(snapshot.reconciliation.status, expected);
    assert.equal(snapshot.readiness.ready, false);
  }
});

test('reported reconciliation failure is critical and cannot authorize financial recovery', () => {
  const snapshot = core.buildSupervisionSnapshot({ ...input(), reconciliation: { status: 'healthy', observedAt, lastCompletedAt: observedAt, pendingCount: 0, failedCount: 1, source: 'fixture' }, tasks: [{ id: 'order-retry', financial: true, state: 'failed', attempts: 0, maxAttempts: 1, idempotencyKey: 'fixture' }] });
  assert.equal(snapshot.reconciliation.status, 'down');
  assert.equal(snapshot.issues.find(x => x.id === 'reconciliation:health').severity, 'critical');
  assert.equal(snapshot.readiness.ready, false);
  assert.deepEqual(snapshot.nonFinancialRecovery, []);
  assert.equal(snapshot.financialActions, 'forbidden');
});

test('schema requires new evidence; baseline packaging lacks the evaluator and must be updated before import', () => {
  const schema = JSON.parse(source(T06, 'deploy/ovh/supervision-state.schema.json'));
  assert.ok(schema.required.includes('orders'));
  assert.ok(schema.required.includes('reconciliation'));
  assert.equal(schema.additionalProperties, false);
  assert.ok(source(T1, 'Dockerfile').includes('deploy/ovh/supervision-core.mjs'));
  assert.equal(source(T1, 'Dockerfile').includes('deploy/ovh/supervision-evaluators.mjs'), false);
  assert.ok(originalCore.includes("from './supervision-evaluators.mjs'"));
});

test('all cross-contract scenarios perform zero fetch calls; source identities are deterministic', () => {
  assert.equal(fetchCalls, 0);
  assert.equal(createHash('sha256').update(originalCore).digest('hex'), '3479344258b1f039f8b69d2e6b0b44423d4c14e9dcff3b324e57c2854217d6bc');
  assert.equal(createHash('sha256').update(evaluator).digest('hex'), '0d31160c964f482effa42ab8e089dbe16d3ce14f2623983b537f2d25a81b7baf');
  globalThis.fetch = originalFetch;
});
