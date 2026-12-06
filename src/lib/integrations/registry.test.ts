import test from 'node:test';
import assert from 'node:assert/strict';
import { getIntegrationConfiguration, getRequiredEnvironmentErrors, INTEGRATIONS, KEYLESS_DATA_SOURCES } from './registry.ts';

test('integration registry never exposes secret values', () => {
  const environment = Object.fromEntries(INTEGRATIONS.flatMap(item => item.env.map(name => [name, `synthetic-test-value-${name}`])));
  const snapshot = JSON.stringify(getIntegrationConfiguration(environment));
  for (const integration of INTEGRATIONS) {
    for (const variable of integration.env) {
      const value = environment[variable];
      if (value) assert.equal(snapshot.includes(value), false);
    }
  }
});

test('configured is not live evidence and missing optional features remain unavailable', () => {
  const rows = getIntegrationConfiguration({ ANTHROPIC_API_KEY: 'synthetic-test-only' });
  assert.equal(rows.find(row => row.id === 'anthropic')?.availability, 'not_probed');
  assert.equal(rows.find(row => row.id === 'openai')?.availability, 'not_configured');
  assert.ok(rows.every(row => row.evidence === 'configuration_only'));
});

test('core does not require AI or payment keys; those capabilities still do', () => {
  const core = Object.fromEntries(INTEGRATIONS.filter(row => row.kind === 'core')
    .flatMap(row => row.env.map(name => [name, 'synthetic-core-value'])));
  assert.deepEqual(getRequiredEnvironmentErrors('core', core), []);
  assert.ok(getRequiredEnvironmentErrors('ai', core).some(error => error.includes('ANTHROPIC_API_KEY')));
  assert.ok(getRequiredEnvironmentErrors('payment', core).some(error => error.includes('STRIPE_SECRET_KEY')));
  assert.ok(getRequiredEnvironmentErrors('all', core).length > 0);
  assert.ok(getRequiredEnvironmentErrors('ai', {}).some(error => error.includes('SUPABASE_SERVICE_ROLE_KEY')));
  assert.ok(getRequiredEnvironmentErrors('core', { ...core, CRON_SECRET: '  ' }).some(error => error.includes('CRON_SECRET')));
});

test('every integration has a stable unique id', () => {
  const ids = INTEGRATIONS.map((item) => item.id);
  assert.equal(new Set(ids).size, ids.length);
});

test('MIDAS keeps several keyless market-data fallbacks', () => {
  assert.ok(KEYLESS_DATA_SOURCES.length >= 5);
});
