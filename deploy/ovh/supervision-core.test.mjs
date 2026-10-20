import assert from 'node:assert/strict';
import test from 'node:test';
import { AGENT_NAMES, availabilityReport, buildSupervisionSnapshot, executeNonFinancialRecovery, notifyAlerts, transitionAlerts } from './supervision-core.mjs';

const NOW = '2026-10-20T12:00:00.000Z';

function healthyInput() {
  return {
    observedAt: NOW,
    services: ['app', 'watchdog', 'live-worker', 'analysis-worker'].map(name => ({ name, status: 'healthy', latencyMs: 20,
      consecutiveFailures: 0, checkedAt: NOW })),
    agents: AGENT_NAMES.map(name => ({ name, status: 'healthy', observedAt: NOW, latencyMs: 10 })),
    providers: [{ name: 'kraken', configured: true, reachable: true, authenticated: true, latencyMs: 30, quoteObservedAt: NOW,
      quota: { used: 10, limit: 100 }, cost: { spentMicros: 100, budgetMicros: 1_000 } }],
    positions: { status: 'healthy', observedAt: NOW, count: 0, source: 'paper-db' },
    orders: { status: 'healthy', observedAt: NOW, count: 0, source: 'paper-db' },
    reconciliation: { status: 'healthy', observedAt: NOW, lastCompletedAt: NOW, pendingCount: 0,
      failedCount: 0, source: 'paper-db' },
    queues: [{ name: 'analysis', observedAt: NOW, depth: 0, oldestMessageAgeMs: 0, deadLetterDepth: 0, consumerCount: 1 }],
    circuitBreakers: [{ name: 'market-data', state: 'closed', observedAt: NOW, failureCount: 0 }],
    host: { cpuPercent: 20, memoryPercent: 30, diskPercent: 40, network: { rxBytes: 1, txBytes: 2, errors: 0 } },
    backups: [{ name: 'daily', createdAt: NOW, checksumVerified: true, restoreTestedAt: NOW }],
    dependencies: [{ name: 'node', expected: '24', actual: '24', ok: true }],
    tasks: [],
  };
}

test('healthy evidence yields a read-only healthy snapshot for exactly six agents', () => {
  const snapshot = buildSupervisionSnapshot(healthyInput());
  assert.equal(snapshot.status, 'healthy');
  assert.equal(snapshot.financialActions, 'forbidden');
  assert.equal(snapshot.automaticRestarts, 'forbidden');
  assert.deepEqual(snapshot.readiness, { state: 'READY', ready: true, reasons: [] });
  assert.deepEqual(snapshot.agents.map(row => row.name), AGENT_NAMES);
  assert.equal(snapshot.issues.length, 0);
});

test('provider outage, stale quote, quota, costs and host pressure are diagnosed independently', () => {
  const input = healthyInput();
  input.providers = [
    { name: 'kraken', configured: true, reachable: false, authenticated: false, quoteObservedAt: NOW },
    { name: 'metaapi', configured: true, reachable: true, authenticated: true, latencyMs: 3_000,
      quoteObservedAt: '2026-10-20T11:50:00.000Z', quota: { used: 90, limit: 100 },
      cost: { spentMicros: 900, budgetMicros: 1_000 } },
  ];
  input.host = { cpuPercent: 90, memoryPercent: 95, diskPercent: 96, network: { rxBytes: 1, txBytes: 2, errors: 4 } };
  const snapshot = buildSupervisionSnapshot(input);
  assert.equal(snapshot.status, 'down');
  assert.equal(snapshot.degradedMode, 'hold_observation');
  assert.deepEqual(snapshot.providers[0].reasons, ['unreachable']);
  assert.ok(snapshot.providers[1].reasons.includes('quote_stale'));
  assert.ok(snapshot.providers[1].reasons.includes('latency_high'));
  assert.equal(snapshot.host.status, 'down');
  assert.ok(snapshot.issues.some(row => row.id === 'host:resources' && row.severity === 'critical'));
});

test('missing or stale agent receipts fail closed without inventing a seventh agent', () => {
  const input = healthyInput();
  input.agents = input.agents.filter(row => row.name !== 'calendar');
  input.agents[0].observedAt = '2026-10-20T10:00:00.000Z';
  input.agents.push({ name: 'invented-agent', status: 'healthy', observedAt: NOW });
  const snapshot = buildSupervisionSnapshot(input);
  assert.equal(snapshot.agents.length, 6);
  assert.equal(snapshot.agents.find(row => row.name === 'calendar').status, 'unknown');
  assert.equal(snapshot.agents.find(row => row.name === 'technical').status, 'degraded');
});

test('agent latency is supervised independently from receipt freshness', () => {
  const input = healthyInput();
  input.agents[0].latencyMs = 2_001;
  const snapshot = buildSupervisionSnapshot(input);
  assert.equal(snapshot.agents[0].status, 'degraded');
  assert.ok(snapshot.agents[0].reasons.includes('latency_high'));
  assert.equal(snapshot.readiness.state, 'NOT_READY');
});

test('future observation timestamps fail closed for agents, quotes and backups', () => {
  const input = healthyInput();
  const future = '2026-10-21T12:00:00.000Z';
  input.agents = input.agents.map(row => ({ ...row, observedAt: future }));
  input.providers[0].quoteObservedAt = future;
  input.backups[0].createdAt = future;
  input.backups[0].restoreTestedAt = future;
  const snapshot = buildSupervisionSnapshot(input);
  assert.ok(snapshot.agents.every(row => row.status === 'unknown'));
  assert.equal(snapshot.providers[0].status, 'unknown');
  assert.equal(snapshot.backups[0].status, 'degraded');
  assert.equal(snapshot.agents[0].ageMs, null);
  assert.equal(snapshot.providers[0].quoteAgeMs, null);
  assert.equal(snapshot.backups[0].createdAgeMs, null);
  assert.equal(snapshot.backups[0].restoreAgeMs, null);
  assert.equal(snapshot.readiness.state, 'NOT_READY');
});

test('stale or future position, order and reconciliation evidence never report READY', () => {
  const stale = healthyInput();
  stale.positions.observedAt = '2026-10-20T11:58:00.000Z';
  stale.orders.observedAt = '2026-10-20T11:58:00.000Z';
  stale.reconciliation.lastCompletedAt = '2026-10-20T11:50:00.000Z';
  stale.services.find(row => row.name === 'watchdog').checkedAt = '2026-10-20T11:50:00.000Z';
  const staleSnapshot = buildSupervisionSnapshot(stale);
  assert.equal(staleSnapshot.positions.status, 'degraded');
  assert.equal(staleSnapshot.orders.status, 'degraded');
  assert.equal(staleSnapshot.reconciliation.status, 'degraded');
  assert.equal(staleSnapshot.services.find(row => row.name === 'watchdog').status, 'degraded');
  assert.equal(staleSnapshot.readiness.state, 'NOT_READY');

  const future = healthyInput();
  future.positions.observedAt = '2026-10-21T12:00:00.000Z';
  future.orders.observedAt = '2026-10-21T12:00:00.000Z';
  future.reconciliation.lastCompletedAt = '2026-10-21T12:00:00.000Z';
  future.services.find(row => row.name === 'watchdog').checkedAt = '2026-10-21T12:00:00.000Z';
  const futureSnapshot = buildSupervisionSnapshot(future);
  assert.equal(futureSnapshot.positions.status, 'unknown');
  assert.equal(futureSnapshot.orders.status, 'unknown');
  assert.equal(futureSnapshot.reconciliation.status, 'unknown');
  assert.equal(futureSnapshot.services.find(row => row.name === 'watchdog').status, 'unknown');
  assert.equal(futureSnapshot.readiness.state, 'NOT_READY');
});

test('queue outage and open circuit breaker are critical and recover by transition', () => {
  const healthy = buildSupervisionSnapshot(healthyInput());
  const brokenInput = healthyInput();
  brokenInput.queues[0] = { ...brokenInput.queues[0], depth: 8, deadLetterDepth: 1, consumerCount: 0 };
  brokenInput.circuitBreakers[0] = { ...brokenInput.circuitBreakers[0], state: 'open', failureCount: 3 };
  const broken = buildSupervisionSnapshot(brokenInput);
  assert.equal(broken.status, 'down');
  assert.equal(broken.readiness.state, 'NOT_READY');
  assert.ok(broken.issues.some(row => row.id === 'queue:analysis' && row.severity === 'critical'));
  assert.ok(broken.issues.some(row => row.id === 'circuit:market-data' && row.severity === 'critical'));
  assert.equal(transitionAlerts(healthy, broken).filter(row => row.event === 'opened').length, 2);
  assert.equal(transitionAlerts(broken, healthy).filter(row => row.event === 'resolved').length, 2);
});

test('missing operational evidence cannot create a false READY state', () => {
  const input = healthyInput();
  delete input.positions;
  delete input.orders;
  delete input.reconciliation;
  delete input.queues;
  delete input.circuitBreakers;
  input.services = input.services.filter(row => row.name !== 'watchdog');
  const snapshot = buildSupervisionSnapshot(input);
  assert.equal(snapshot.readiness.state, 'NOT_READY');
  assert.ok(snapshot.readiness.reasons.includes('service_not_ready:watchdog'));
  assert.ok(snapshot.readiness.reasons.includes('positions_not_ready'));
  assert.ok(snapshot.readiness.reasons.includes('orders_not_ready'));
  assert.ok(snapshot.readiness.reasons.includes('reconciliation_not_ready'));
  assert.ok(snapshot.readiness.reasons.includes('queues_not_ready'));
  assert.ok(snapshot.readiness.reasons.includes('circuits_not_ready'));
});

test('only retryable non-financial tasks receive a non-executing recovery recommendation', () => {
  const input = healthyInput();
  input.tasks = [
    { id: 'report', financial: false, state: 'failed', attempts: 1, maxAttempts: 3, idempotencyKey: 'report-1' },
    { id: 'report-duplicate', financial: false, state: 'failed', attempts: 1, maxAttempts: 3, idempotencyKey: 'report-1' },
    { id: 'order', financial: true, state: 'failed', attempts: 0, maxAttempts: 3, idempotencyKey: 'order-1' },
    { id: 'unclassified', state: 'failed', attempts: 0, maxAttempts: 3, idempotencyKey: 'unknown-1' },
    { id: 'invalid-classification', financial: 'false', state: 'failed', attempts: 0, maxAttempts: 3, idempotencyKey: 'invalid-1' },
    { id: 'unsafe', financial: false, state: 'failed', attempts: 0, maxAttempts: 3 },
  ];
  assert.deepEqual(buildSupervisionSnapshot(input).nonFinancialRecovery, [{ taskId: 'report', idempotencyKey: 'report-1',
    nextAttempt: 2, financial: false, action: 'retry_non_financial', automaticExecution: false }]);
});

test('non-financial recovery executes only an explicit safe plan with stable identity', async () => {
  const calls = [];
  const result = await executeNonFinancialRecovery([
    { taskId: 'report', idempotencyKey: 'report-1', nextAttempt: 2, financial: false,
      action: 'retry_non_financial', automaticExecution: false },
    { taskId: 'report-duplicate', idempotencyKey: 'report-1', nextAttempt: 2, financial: false,
      action: 'retry_non_financial', automaticExecution: false },
    { taskId: 'invalid-attempt', idempotencyKey: 'invalid-1', nextAttempt: 0, financial: false,
      action: 'retry_non_financial', automaticExecution: false },
    { taskId: 'forged-order', idempotencyKey: 'order-1', nextAttempt: 1, financial: true,
      action: 'retry_non_financial', automaticExecution: false },
    { taskId: 'unsafe', idempotencyKey: 'unsafe-1', nextAttempt: 1, action: 'execute_order', automaticExecution: false },
  ], async plan => { calls.push(plan); return { completed: true }; });
  assert.deepEqual(calls, [{ taskId: 'report', idempotencyKey: 'report-1', attempt: 2 }]);
  assert.equal(result.status, 'completed');
  assert.equal(result.attempted, 1);
});

test('reconciliation failures are critical while pending work remains observable', () => {
  const input = healthyInput();
  input.reconciliation.pendingCount = 4;
  input.reconciliation.failedCount = 1;
  const snapshot = buildSupervisionSnapshot(input);
  assert.equal(snapshot.reconciliation.status, 'down');
  assert.equal(snapshot.reconciliation.pendingCount, 4);
  assert.ok(snapshot.reconciliation.reasons.includes('reconciliation_failures_present'));
  assert.ok(snapshot.issues.some(row => row.id === 'reconciliation:health' && row.severity === 'critical'));
  assert.equal(snapshot.readiness.state, 'NOT_READY');
});

test('missing network evidence fails closed instead of reporting a healthy host', () => {
  const input = healthyInput();
  input.host.network = {};
  const snapshot = buildSupervisionSnapshot(input);
  assert.equal(snapshot.host.status, 'unknown');
  assert.ok(snapshot.host.reasons.includes('resource_metric_missing'));
});

test('alerts are deduplicated by transition and notifier receipts fail closed', async () => {
  const healthy = buildSupervisionSnapshot(healthyInput());
  const brokenInput = healthyInput();
  brokenInput.services[0].status = 'down';
  const broken = buildSupervisionSnapshot(brokenInput);
  const opened = transitionAlerts(healthy, broken);
  assert.equal(opened.length, 1);
  assert.equal(opened[0].event, 'opened');
  assert.equal(transitionAlerts(broken, broken).length, 0);
  assert.equal(transitionAlerts(broken, healthy)[0].event, 'resolved');
  const receipt = await notifyAlerts(opened, async () => ({ delivered: true }));
  assert.deepEqual(receipt, { status: 'delivered', attempted: 1, delivered: 1 });
  assert.deepEqual(await notifyAlerts(opened), { status: 'not_configured', attempted: 0, delivered: 0 });
});

test('availability report separates healthy availability from observable evidence', () => {
  const healthy = buildSupervisionSnapshot(healthyInput());
  const degradedInput = healthyInput();
  degradedInput.services[0].status = 'degraded';
  const degraded = buildSupervisionSnapshot(degradedInput);
  assert.deepEqual(availabilityReport([healthy, degraded]), {
    schema: 'midas.availability.v1', samples: 2, availabilityPercent: 50, observabilityPercent: 100,
    services: [
      { name: 'analysis-worker', samples: 2, availabilityPercent: 100 },
      { name: 'app', samples: 2, availabilityPercent: 50 },
      { name: 'live-worker', samples: 2, availabilityPercent: 100 },
      { name: 'watchdog', samples: 2, availabilityPercent: 100 },
    ],
  });
});
