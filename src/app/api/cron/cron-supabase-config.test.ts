import assert from 'node:assert/strict';
import { register } from 'node:module';
import { mock, test } from 'node:test';

register(`data:text/javascript,export async function resolve(specifier, context, nextResolve) {
  return nextResolve(specifier === 'next/server' ? 'next/server.js' : specifier, context);
}`, import.meta.url);

let clientCreations = 0;
mock.module('@supabase/supabase-js', {
  namedExports: {
    createClient: () => {
      clientCreations++;
      throw new Error('client must not be created without complete runtime configuration');
    },
  },
});
mock.module('@/lib/cron-auth', {
  namedExports: { assertCronAuth: () => null },
});

const routes = await Promise.all([
  import('./contest-monthly/route.ts'),
  import('./contest-weekly/route.ts'),
  import('./ranking-monthly/route.ts'),
]);

test('cron routes import without Supabase configuration and fail closed at request time', async () => {
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;

  assert.equal(clientCreations, 0);
  for (const route of routes) {
    const response = await route.GET(new Request('http://localhost/api/cron/synthetic'));
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { error: 'service unavailable' });
  }
  assert.equal(clientCreations, 0);
});
