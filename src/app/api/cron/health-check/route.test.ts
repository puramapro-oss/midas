import assert from 'node:assert/strict';
import { register } from 'node:module';
import { mock, test } from 'node:test';
import type { NextRequest } from 'next/server';
import { INTEGRATIONS } from '../../../../lib/integrations/registry.ts';

register(`data:text/javascript,export async function resolve(specifier, context, nextResolve) {
  return nextResolve(specifier === 'next/server' ? 'next/server.js' : specifier, context);
}`, import.meta.url);

let storageError: string | null = null;
let calls = 0;
mock.module('@supabase/supabase-js', { namedExports: { createClient: () => ({
  from: () => ({ select: () => ({ limit: async () => ({ error: storageError ? { message: storageError } : null }) }) }),
}) } });
mock.module('../../../../lib/cache/upstash.ts', { namedExports: { redis: { ping: async () => 'PONG' } } });
mock.module('../../../../lib/circuit-breaker.ts', { namedExports: {
  getCircuitBreaker: () => ({ execute: (fn: () => Promise<void>) => fn() }),
  getServiceStatus: () => ({}),
} });
const { GET } = await import('./route.ts');

test('health-check distinguishes configuration, unavailable optional features and actual probes', async t => {
  for (const row of INTEGRATIONS) for (const name of row.env) delete process.env[name];
  for (const row of INTEGRATIONS.filter(row => row.kind === 'core')) {
    for (const name of row.env) process.env[name] = name.endsWith('_URL') ? 'http://127.0.0.1:4643' : 'synthetic-test-only';
  }
  t.mock.method(globalThis, 'fetch', async () => {
    calls++;
    return Response.json({ error: [], result: { status: 'online' } });
  });
  const request = () => new Request('http://127.0.0.1/api/cron/health-check', {
    headers: { authorization: 'Bearer synthetic-test-only' },
  }) as NextRequest;

  await t.test('authorization fails before any probe', async () => {
    const response = await GET(new Request('http://127.0.0.1/api/cron/health-check') as NextRequest);
    assert.equal(response.status, 401);
    assert.equal(calls, 0);
  });
  await t.test('missing optional keys are explicit, not up and not global core requirements', async () => {
    const response = await GET(request());
    const result = await response.json();
    assert.equal(response.status, 200);
    assert.equal(result.coreStatus, 'healthy');
    assert.equal(result.status, 'degraded');
    assert.equal(result.readiness, 'not_evaluated');
    assert.equal(result.services.configuration.status, 'configured');
    assert.equal(result.services.configuration.evidence, 'configuration_only');
    assert.equal(result.services.claude.status, 'not_configured');
    assert.equal(result.services.stripe.status, 'not_configured');
    assert.equal(result.services.supabase.evidence, 'read_only_probe');
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    assert.equal(calls, 1);
  });
  await t.test('synthetic AI key never becomes live evidence', async () => {
    process.env.ANTHROPIC_API_KEY = 'synthetic-never-sent';
    const result = await (await GET(request())).json();
    assert.equal(result.services.claude.status, 'not_probed');
    assert.equal(result.services.claude.evidence, 'configuration_only');
    assert.equal(calls, 2);
    assert.equal(JSON.stringify(result).includes('synthetic-never-sent'), false);
  });
  await t.test('required storage failure is 503 and does not echo provider text', async () => {
    storageError = 'synthetic-private-provider-detail';
    const response = await GET(request());
    const result = await response.json();
    assert.equal(response.status, 503);
    assert.equal(result.coreStatus, 'degraded');
    assert.equal(result.services.supabase.status, 'down');
    assert.equal(JSON.stringify(result).includes(storageError), false);
  });
});
