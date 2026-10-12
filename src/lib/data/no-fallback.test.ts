import test, { mock } from 'node:test';
import assert from 'node:assert/strict';

let quota = 0;
mock.module('@/lib/cache/upstash', { namedExports: {
  redis: { incr: async () => 1, expire: async () => true },
  cacheGet: async () => quota, cacheSet: async () => {},
  cacheGetOrSet: async (_key: string, load: () => Promise<unknown>) => load(),
} });
mock.module('resend', { namedExports: { Resend: class { constructor() { throw Error('No email allowed'); } } } });
mock.module('@supabase/supabase-js', { namedExports: { createClient: () => { throw Error('No database allowed'); } } });
const { fetchWithFallback } = await import('./api-manager.ts');
const { fetchFreeCryptoNews } = await import('./free-crypto-news.ts');

test('quota, exception ou absence primaire: jamais un relais', async () => {
  let alternateCalls = 0; let primaryCalls = 0;
  const fallbacks = [{ name: 'alternate', fetch: async () => { alternateCalls++; return 'forbidden'; } }];
  quota = 100;
  const result = await fetchWithFallback({ name: 'newsapi', fetch: async () => { primaryCalls++; return 'news'; } }, fallbacks);
  assert.equal(result.unavailable_reason, 'quota_exhausted'); assert.equal(primaryCalls, 0);
  quota = 0;
  for (const fetch of [async () => null, async () => { throw Error('provider denied'); }]) {
    assert.equal((await fetchWithFallback({ name: 'newsapi', fetch }, fallbacks)).source, 'none');
  }
  assert.equal(alternateCalls, 0);
});
test('news valide conserve source/date; malformé/refus ne déclenche pas Reddit', async t => {
  let body: unknown = { articles: [{ title: 'Synthetic', link: 'https://example.invalid/news', description: 'Controlled', source: 'synthetic', pubDate: new Date().toISOString() }] };
  let status = 200; let calls = 0;
  t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    calls++; assert.equal(new URL(url).hostname, 'cryptocurrency.cv');
    assert.equal(new Headers(options.headers).has('user-agent'), false);
    return Response.json(body, { status });
  });
  assert.equal((await fetchFreeCryptoNews())[0].source, 'synthetic');
  body = { articles: [{}] }; assert.deepEqual(await fetchFreeCryptoNews(), []);
  status = 403; assert.deepEqual(await fetchFreeCryptoNews(), []); assert.equal(calls, 3);
});
