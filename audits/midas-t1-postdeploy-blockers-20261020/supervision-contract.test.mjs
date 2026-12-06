// Cross-owner qualification only. Never execute a recovery, restart or provider request.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const ownerTree = '/Users/matissdornier/purama/midas/.worktrees/midas-t06-supervision-20261020';
const ownerCommit = 'fea032ca649b403aa8ccc255fbdbfd2c5c143558';
const ownerFile = `${ownerTree}/deploy/ovh/supervision-core.mjs`;
assert.deepEqual(readFileSync(ownerFile), execFileSync('git', ['-C', ownerTree, 'show', `${ownerCommit}:deploy/ovh/supervision-core.mjs`]));
const { AGENT_NAMES, buildSupervisionSnapshot, transitionAlerts } = await import(pathToFileURL(ownerFile).href);
const runtime = JSON.parse(readFileSync(new URL('./runtime-current.json', import.meta.url)));
const observedAt = runtime.checked_at;
const future = new Date(Date.parse(observedAt) + 86_400_000).toISOString();
const receipt = {
  observedAt,
  services: runtime.services.map(row => ({ name: row.name, status: row.health, checkedAt: observedAt })),
  agents: runtime.latest_analysis[0].agents.map(row => ({
    name: row.name, status: row.admitted ? 'healthy' : 'unknown',
    observedAt: runtime.latest_analysis[0].created_at,
  })),
  // Unknown fields remain unknown; host, provider quotes and restoration are not invented.
};

test('accepts the recorded six-agent contract without certifying unavailable agents or finance', () => {
  const result = buildSupervisionSnapshot(receipt);
  assert.equal(result.agents.length, 6);
  assert.deepEqual(result.agents.map(row => row.name), AGENT_NAMES);
  assert.notEqual(result.agents.find(row => row.name === 'calendar').status, 'healthy');
  assert.notEqual(result.status, 'healthy');
  assert.equal(result.financialActions, 'forbidden');
  assert.equal(result.automaticRestarts, 'forbidden');
});

test('must not classify future agent/quote timestamps as fresh healthy observations', () => {
  const result = buildSupervisionSnapshot({
    ...receipt,
    agents: AGENT_NAMES.map(name => ({ name, status: 'healthy', observedAt: future })),
    providers: [{ name: 'synthetic', configured: true, reachable: true, authenticated: true, quoteObservedAt: future }],
  });
  assert.ok(result.agents.every(row => row.status !== 'healthy'), 'future agent times must be unknown or degraded');
  assert.notEqual(result.providers[0].status, 'healthy', 'future quote must not pass freshness');
});

test('recovery must require an explicit non-financial classification, not an omitted flag', () => {
  const result = buildSupervisionSnapshot({ ...receipt,
    tasks: [{ id: 'unclassified', state: 'failed', attempts: 0, maxAttempts: 2, idempotencyKey: 'synthetic-only' }],
  });
  assert.deepEqual(result.nonFinancialRecovery, []);
});

test('replaying the same unavailable evidence does not produce repeated transition alerts', () => {
  const first = buildSupervisionSnapshot(receipt);
  const second = buildSupervisionSnapshot(receipt);
  assert.ok(transitionAlerts(null, first).length > 0);
  assert.deepEqual(transitionAlerts(first, second), []);
});
