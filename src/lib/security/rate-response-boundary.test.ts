import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sourceLoader } from '../../../audits/midas-t4-20261012/source-loader.mjs';
for (const invalid of [[-1,60],[0,60],[1.5,60],[1,-1],[1,-2],[1,61],[1,1.5],[1,NaN]]) {
  test(`incoherent Redis count/expiry ${JSON.stringify(invalid)} cannot grant a quota`, async () => {
    const route = sourceLoader({ '@/lib/cache/upstash': { redis: { eval: async () => invalid } } })('src/lib/utils/rate-limiter.ts');
    assert.deepEqual(await route.checkRateLimit('synthetic-a','free'),{allowed:false,limit:30,remaining:0,reset:0});
  });
}
test('an unavailable quota returns a finite nonnegative HTTP Retry-After', () => {
  const route = sourceLoader({ '@/lib/cache/upstash': { redis: {} } })('src/lib/utils/rate-limiter.ts');
  const seconds=Number(route.rateLimitHeaders({allowed:false,limit:30,remaining:0,reset:0})['Retry-After']);
  assert.ok(Number.isSafeInteger(seconds) && seconds >= 0);
});
