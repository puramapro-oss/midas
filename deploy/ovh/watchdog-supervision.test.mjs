import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizeWatchdogChecks } from './watchdog-supervision.mjs';
import { buildSupervisionSnapshot } from './supervision-core.mjs';
import { shouldDeliverWatchdogAlert } from './watchdog-alerts.mjs';

const at = '2026-10-20T18:00:00.000Z';
const paths = ['/api/status', '/api/cron/broker-readiness',
  '/api/cron/reconciliation', '/api/cron/live-reconciliation'];
const results = () => paths.map(path => ({ path, ok: true, latencyMs: 42 }));

test('adopted T06 core qualifies endpoint probes without claiming six agents or financial readiness', () => {
  const result = summarizeWatchdogChecks(results(), at);
  assert.equal(result.state, 'healthy');
  assert.equal(result.scope, 'endpoint_observations_only');
  assert.equal(result.fullQualification, false);
  assert.equal(result.financialActions, 'forbidden');
  assert.equal(result.automaticRestarts, 'forbidden');
  assert.equal(result.services.length, 4);
});

test('latency, malformed, missing or duplicate evidence degrades the cycle', () => {
  const slow = results(); slow[1].latencyMs = 1501;
  const failed = results(); failed[2].ok = false;
  const duplicate = results(); duplicate[3] = duplicate[0];
  const nonBoolean = results(); nonBoolean[0].ok = 'true';
  const invalidLatency = results(); invalidLatency[0].latencyMs = -1;
  for (const rows of [slow, failed, duplicate, nonBoolean, invalidLatency, [], results().slice(1), [...results(), {}]]) {
    assert.equal(summarizeWatchdogChecks(rows, at).state, 'degraded');
  }
  assert.equal(summarizeWatchdogChecks(results(), 'invalid').state, 'degraded');
  assert.deepEqual(summarizeWatchdogChecks(slow, at).services[1].reasons, ['latency_high']);
});

test('repeated faults preserve the existing hourly notification budget and recovery semantics', () => {
  const rows = results(); rows[0].ok = false;
  const first = summarizeWatchdogChecks(rows, at);
  const replay = summarizeWatchdogChecks(rows, at);
  assert.equal(shouldDeliverWatchdogAlert(replay.state, first.state, 1000, 500), false);
  assert.equal(shouldDeliverWatchdogAlert('healthy', first.state, 1000, 500), true);
  assert.equal(first.financialActions, 'forbidden');
});

test('integrated owner correction still rejects future evidence and unclassified financial recovery', () => {
  const future = new Date(Date.parse(at) + 1).toISOString();
  const snapshot = buildSupervisionSnapshot({
    observedAt: at,
    agents: [{ name: 'calendar', status: 'healthy', observedAt: future }],
    providers: [{ name: 'synthetic', configured: true, reachable: true, authenticated: true, quoteObservedAt: future }],
    tasks: [{ id: 'synthetic', state: 'failed', attempts: 0, maxAttempts: 1, idempotencyKey: 'fixture' }],
  });
  assert.notEqual(snapshot.agents.find(row => row.name === 'calendar').status, 'healthy');
  assert.notEqual(snapshot.providers[0].status, 'healthy');
  assert.deepEqual(snapshot.nonFinancialRecovery, []);
});
