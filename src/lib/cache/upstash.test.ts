import test, { mock } from 'node:test';
import assert from 'node:assert/strict';

// Controlled atomic-command model, not live Redis proof. Production Lua is
// dispatched intact; SDK transport configuration is asserted separately here.
const values = new Map<string, unknown>();
const generations = new Map<string, { token: unknown; expires: number }>();
const configurations: Array<Record<string, unknown>> = [];
let beforePublish: (() => Promise<void>) | undefined;
class ControlledRedis {
  constructor(config: Record<string, unknown>) { configurations.push(config); }
  async get(key: string) { return values.get(key) ?? null; }
  async del(key: string, generation: string) { values.delete(key); generations.delete(generation); return 1; }
  async eval(script: string, keys: string[], args: unknown[]) {
    if (script.includes('reserve-v1')) {
      const hit = values.get(keys[0]);
      if (hit !== null && hit !== undefined) return [1, hit];
      generations.set(keys[1], { token: args[0], expires: performance.now() + Number(args[1]) });
      return [0];
    }
    if (script.includes('publish-v1')) {
      const gate = beforePublish; beforePublish = undefined; if (gate) await gate();
      const generation = generations.get(keys[1]);
      if (!generation || generation.token !== args[0] || generation.expires <= performance.now()) return 0;
      values.set(keys[0], JSON.parse(String(args[1]))); generations.delete(keys[1]); return 1;
    }
    assert.ok(script.includes('replace-v1'));
    values.set(keys[0], JSON.parse(String(args[0]))); generations.delete(keys[1]); return 1;
  }
}
mock.module('@upstash/redis', { namedExports: { Redis: ControlledRedis } });
process.env.UPSTASH_REDIS_REST_URL = 'https://controlled.invalid';
process.env.UPSTASH_REDIS_REST_TOKEN = 'synthetic';
const { cacheGet, cacheGetOrSet, cacheSet, cacheDelete } = await import('./upstash.ts');
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done; }); return { promise, resolve }; }

test('T5 delayed old publication cannot replace the newer generation', async () => {
  const entered = deferred<void>(), release = deferred<void>();
  beforePublish = async () => { entered.resolve(); await release.promise; };
  const older = cacheGetOrSet('race', async () => ({ timestamp: 1 }), 60);
  await entered.promise;
  const newer = await cacheGetOrSet('race', async () => ({ timestamp: 2 }), 60);
  release.resolve();
  assert.deepEqual(await older, newer); assert.deepEqual(await cacheGet('race'), newer);
});
test('delayed old publication remains rejected after the winner expires or is deleted', async () => {
  const entered = deferred<void>(), release = deferred<void>();
  beforePublish = async () => { entered.resolve(); await release.promise; };
  const older = cacheGetOrSet('expired-winner', async () => 'old', 60);
  await entered.promise;
  await cacheGetOrSet('expired-winner', async () => 'new', 60);
  await cacheDelete('expired-winner');
  const rejection = assert.rejects(older, /expired or superseded/); release.resolve(); await rejection;
  assert.equal(await cacheGet('expired-winner'), null);
});
test('explicit replacement and invalidation revoke an in-flight fetch', async () => {
  for (const action of ['replace', 'delete'] as const) {
    const started = deferred<void>(), fetched = deferred<string>();
    const old = cacheGetOrSet(action, async () => { started.resolve(); return fetched.promise; }, 60);
    await started.promise;
    if (action === 'replace') await cacheSet(action, 'replacement', 60); else await cacheDelete(action);
    const result = action === 'delete' ? assert.rejects(old, /expired or superseded/) : old;
    fetched.resolve('old');
    if (action === 'replace') assert.equal(await result, 'replacement'); else await result;
  }
});
test('expired lease cannot publish even when the client still has time', async () => {
  const value = cacheGetOrSet('lease', async () => { generations.clear(); return 'stale'; }, 60);
  await assert.rejects(value, /expired or superseded/);
  assert.equal(await cacheGet('lease'), null);
});
test('an old fetch failure does not revoke a newer generation', async () => {
  const a = deferred<string>(), b = deferred<string>(), startedA = deferred<void>(), startedB = deferred<void>();
  const old = cacheGetOrSet('failure', async () => { startedA.resolve(); await a.promise; throw new Error('old failure'); }, 60);
  await startedA.promise;
  const newer = cacheGetOrSet('failure', async () => { startedB.resolve(); return b.promise; }, 60);
  await startedB.promise;
  const rejected = assert.rejects(old, /old failure/); a.resolve('fail'); await rejected;
  b.resolve('new'); assert.equal(await newer, 'new');
});
test('null stays a miss; false and zero stay hits', async () => {
  await cacheSet('null', null, 60);
  assert.equal(await cacheGetOrSet('null', async () => 7, 60), 7);
  for (const value of [false, 0]) {
    await cacheSet(String(value), value, 60);
    assert.equal(await cacheGetOrSet(String(value), async () => { throw new Error('not a miss'); }, 60), value);
  }
});
test('invalid TTL and a pre-cancelled request cause no I/O', async () => {
  const count = configurations.length;
  for (const ttl of [0, -1, Infinity, 1.5]) await assert.rejects(cacheGetOrSet('invalid', async () => 1, ttl), /TTL/);
  const controller = new AbortController(); controller.abort();
  await assert.rejects(cacheGetOrSet('abort', async () => 1, 60, { signal: controller.signal }), /cancelled/);
  assert.equal(configurations.length, count);
});
test('deadline/cancellation reject promptly and prevent late fetch publication', async () => {
  const fetched = deferred<string>(), entered = deferred<void>(); let signal: AbortSignal | undefined;
  const pending = cacheGetOrSet('timeout', async current => { signal = current; entered.resolve(); return fetched.promise; }, 60, { timeoutMs: 20 });
  await entered.promise; await assert.rejects(pending, /timed out/); assert.equal(signal?.aborted, true);
  fetched.resolve('late'); await new Promise(resolve => setImmediate(resolve));
  assert.equal(await cacheGet('timeout'), null);
});
test('private cache clients disable retries/autopipelining and use a live signal factory', () => {
  assert.ok(configurations.length > 0);
  for (const config of configurations) {
    assert.deepEqual(config.retry, { retries: 0 }); assert.equal(config.enableAutoPipelining, false);
    assert.equal(typeof config.signal, 'function'); assert.ok((config.signal as () => unknown)() instanceof AbortSignal);
  }
});
