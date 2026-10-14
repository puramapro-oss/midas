import assert from 'node:assert/strict';
import { register } from 'node:module';
import { mock, test } from 'node:test';
import { INTEGRATIONS } from '../../../../lib/integrations/registry.ts';

register(`data:text/javascript,export async function resolve(specifier, context, nextResolve) {
  return nextResolve(['next/server', 'next/headers'].includes(specifier) ? specifier + '.js' : specifier, context);
}`, import.meta.url);

let user: { email: string } | null = null;
mock.module('next/headers', { namedExports: { cookies: async () => ({ getAll: () => [] }) } });
mock.module('@/lib/supabase/request-client', { namedExports: { createReadOnlyServerClient: () => ({
  auth: { getUser: async () => ({ data: { user } }) },
}) } });
mock.module('../../../../lib/utils/constants.ts', { namedExports: { SUPER_ADMIN_EMAIL: 'admin@example.invalid' } });
const { GET } = await import('./route.ts');

test('admin integration inventory never certifies readiness from configuration', async t => {
  await t.test('anonymous and non-admin identities cannot read configuration names', async () => {
    assert.equal((await GET()).status, 401);
    user = { email: 'member@example.invalid' };
    assert.equal((await GET()).status, 403);
  });
  await t.test('synthetic fully configured admin response still reports unverified services', async () => {
    user = { email: 'admin@example.invalid' };
    for (const row of INTEGRATIONS) for (const name of row.env) process.env[name] = 'synthetic-never-expose-value';
    const response = await GET();
    const result = await response.json();
    assert.equal(response.status, 200);
    assert.equal(result.ready, null);
    assert.equal(result.readiness_evidence, 'not_probed');
    assert.deepEqual(result.configuration, { core: [], ai: [], payment: [] });
    assert.ok(result.integrations.every((item: { configured: boolean; availability: string }) => item.configured && item.availability === 'not_probed'));
    assert.equal(result.broker_live_activation, 'disabled_by_niyama');
    assert.equal(JSON.stringify(result).includes('synthetic-never-expose-value'), false);
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
  });
});
