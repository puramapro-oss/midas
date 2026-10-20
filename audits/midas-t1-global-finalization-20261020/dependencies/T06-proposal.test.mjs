// Proposed patch only: no owner import, executor, process, network or provider.
import test from 'node:test';
import assert from 'node:assert/strict';
import { AGENT_NAMES, buildSupervisionSnapshot } from './supervision-core.proposed.mjs';

const observedAt = '2026-10-20T17:00:00.000Z';
const time = Date.parse(observedAt);
const iso = value => new Date(value).toISOString();

test('proposed freshness patch rejects future receipts and preserves genuine fresh/stale boundaries', () => {
  const snapshot = at => buildSupervisionSnapshot({
    observedAt,
    agents: AGENT_NAMES.map(name => ({ name, status: 'healthy', observedAt: at })),
    providers: [{ name: 'synthetic', configured: true, reachable: true, authenticated: true, quoteObservedAt: at }],
    backups: [{ name: 'synthetic', createdAt: at, checksumVerified: true, restoreTestedAt: at }],
  });
  const current = snapshot(observedAt);
  assert.ok(current.agents.every(row => row.status === 'healthy'));
  assert.equal(current.providers[0].status, 'healthy');
  assert.equal(current.backups[0].status, 'healthy');
  for (const offset of [1, 86_400_000]) {
    const future = snapshot(iso(time + offset));
    assert.ok(future.agents.every(row => row.status !== 'healthy' && row.ageMs === null));
    assert.notEqual(future.providers[0].status, 'healthy');
    assert.equal(future.providers[0].quoteAgeMs, null);
    assert.notEqual(future.backups[0].status, 'healthy');
    assert.equal(future.backups[0].createdAgeMs, null);
    assert.equal(future.backups[0].restoreAgeMs, null);
  }
  const stale = snapshot(iso(time - 32 * 86_400_000));
  assert.ok(stale.agents.every(row => row.status === 'degraded'));
  assert.equal(stale.providers[0].status, 'degraded');
  assert.equal(stale.backups[0].status, 'degraded');
  assert.equal(current.financialActions, 'forbidden');
  assert.equal(current.automaticRestarts, 'forbidden');
});

test('proposed recovery patch requires explicit false and keeps financial or unknown tasks out', () => {
  const task = { id: 'synthetic', state: 'failed', attempts: 0, maxAttempts: 2, idempotencyKey: 'synthetic-only' };
  const result = financial => buildSupervisionSnapshot({ observedAt, tasks: [{ ...task, ...financial }] });
  for (const fields of [{}, { financial: undefined }, { financial: null }, { financial: true }, { financial: 0 }, { financial: 'false' }]) {
    assert.deepEqual(result(fields).nonFinancialRecovery, []);
  }
  assert.deepEqual(result({ financial: false }).nonFinancialRecovery, [{
    taskId: 'synthetic', idempotencyKey: 'synthetic-only', nextAttempt: 1,
    financial: false, action: 'retry_non_financial', automaticExecution: false,
  }]);
});
