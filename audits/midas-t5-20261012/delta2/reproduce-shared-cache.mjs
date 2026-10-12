// Boundary reproduction of the existing T1-owned shared cache. No product edit.
// A defect reproduction is not a passing correctness test and uses no Redis.
import { mock } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
let value = null, setCalls = 0;
let releaseOldWrite, oldWriteStarted;
const oldWriteGate = new Promise(resolve => { releaseOldWrite = resolve; });
const started = new Promise(resolve => { oldWriteStarted = resolve; });
class ControlledRedis {
  async get() { return value; }
  async set(_key, next) {
    if (++setCalls === 1) { oldWriteStarted(); await oldWriteGate; }
    value = next;
  }
}
mock.module('@upstash/redis', { namedExports: { Redis: ControlledRedis } });
process.env.UPSTASH_REDIS_REST_URL = 'https://controlled.invalid';
process.env.UPSTASH_REDIS_REST_TOKEN = 'synthetic';
const { cacheGetOrSet, cacheGet } = await import('../../../src/lib/cache/upstash.ts');
const older = { timestamp: 1, amount: 10 }, newer = { timestamp: 2, amount: 20 };
const first = cacheGetOrSet('controlled-race', async () => older, 60);
await started;
await cacheGetOrSet('controlled-race', async () => newer, 60);
assert.deepEqual(await cacheGet('controlled-race'), newer);
releaseOldWrite(); await first;
const observed = await cacheGet('controlled-race');
assert.deepEqual(observed, older);
const report = { proof: 'CONTROLLED_DEFECT_REPRODUCTION_NOT_CORRECTNESS_PASS', provider_live: false, redis_live: false,
  owner: 'T1', file: 'src/lib/cache/upstash.ts', symbol: 'cacheGetOrSet', older_overwrites_newer: true,
  expected: newer, observed, scope: 'Concurrent misses with a delayed first Redis write; production Redis timing not tested',
  requested_owner_fix: 'Serialize or atomically version shared cache writes. Expose timeout/cancellation contract to callers. Do not alter monetary data or require real credentials.' };
writeFileSync(new URL('./shared-cache-boundary.json', import.meta.url), JSON.stringify(report, null, 2)+'\n');
console.log(JSON.stringify(report));
