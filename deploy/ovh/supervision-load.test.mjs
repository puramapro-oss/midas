import assert from 'node:assert/strict';
import test from 'node:test';
import { AGENT_NAMES, availabilityReport, buildSupervisionSnapshot } from './supervision-core.mjs';

function fixture(index) {
  const observedAt = new Date(Date.UTC(2026, 9, 20, 12, 0, 0) + index * 1_000).toISOString();
  return {
    observedAt,
    services: Array.from({ length: 24 }, (_, i) => ({ name: `service-${i}`, status: i === index % 24 ? 'degraded' : 'healthy', latencyMs: i * 3,
      checkedAt: observedAt })),
    agents: AGENT_NAMES.map(name => ({ name, status: 'healthy', observedAt })),
    providers: Array.from({ length: 12 }, (_, i) => ({ name: `provider-${i}`, configured: true, reachable: true,
      authenticated: true, latencyMs: i * 5, quoteObservedAt: observedAt, quota: { used: i, limit: 100 },
      cost: { spentMicros: i, budgetMicros: 100 } })),
    positions: { status: 'healthy', observedAt, count: 0, source: 'fixture' },
    orders: { status: 'healthy', observedAt, count: 0, source: 'fixture' },
    reconciliation: { status: 'healthy', observedAt, lastCompletedAt: observedAt, pendingCount: 0,
      failedCount: 0, source: 'fixture' },
    queues: [{ name: 'analysis', observedAt, depth: 0, oldestMessageAgeMs: 0, deadLetterDepth: 0, consumerCount: 1 }],
    circuitBreakers: [{ name: 'market-data', state: 'closed', observedAt, failureCount: 0 }],
    host: { cpuPercent: 20, memoryPercent: 30, diskPercent: 40, network: { rxBytes: index, txBytes: index, errors: 0 } },
    backups: [{ name: 'daily', createdAt: observedAt, checksumVerified: true, restoreTestedAt: observedAt }],
    dependencies: Array.from({ length: 20 }, (_, i) => ({ name: `dependency-${i}`, ok: true })),
  };
}

test('isolated load and performance: 5000 rich snapshots stay deterministic and bounded', { timeout: 10_000 }, () => {
  const started = performance.now();
  const snapshots = Array.from({ length: 5_000 }, (_, index) => buildSupervisionSnapshot(fixture(index)));
  const durationMs = performance.now() - started;
  assert.equal(snapshots.length, 5_000);
  assert.equal(snapshots.every(row => row.schema === 'midas.supervision.v2'), true);
  assert.equal(new Set(snapshots.map(row => row.issueFingerprint)).size, 24);
  assert.equal(availabilityReport(snapshots).samples, 5_000);
  assert.ok(durationMs < 8_000, `5000 snapshots took ${durationMs}ms`);
});
