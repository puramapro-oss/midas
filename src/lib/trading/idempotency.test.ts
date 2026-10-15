import { test } from 'node:test';
import assert from 'node:assert/strict';

/*
 * IDEMPOTENCY GUARD — invariants, errors, concurrency
 *
 * Target: checkIdempotency / clearIdempotency (src/lib/trading/idempotency.ts)
 *
 * Invariants:
 * 1. First submission for a (user, pair, side) triple is never flagged as duplicate.
 * 2. A second concurrent submission for the SAME triple is always flagged as
 *    duplicate — the lock is acquired atomically (SET NX), not read-then-write.
 * 3. Two DIFFERENT triples (different pair or side) never collide.
 * 4. clearIdempotency lets a brand-new submission through immediately after a
 *    failed trade, without waiting for the TTL.
 *
 * Each test uses t.mock.module (test-scoped, auto-restored) rather than the
 * top-level mock.module, which stays mocked across tests in the same file
 * and throws ERR_INVALID_STATE on a second mock.module() for the same
 * specifier.
 */

function fakeRedisStore() {
  const store = new Map<string, unknown>();
  return {
    store,
    async set(key: string, value: unknown, opts?: { nx?: boolean; ex?: number }) {
      if (opts?.nx && store.has(key)) {
        return null; // NX failed: key already present -> duplicate
      }
      store.set(key, value);
      return 'OK';
    },
    async del(key: string) {
      store.delete(key);
    },
    async eval(_script: string, keys: string[], args: string[]) {
      if (store.get(keys[0]) !== args[0]) return 0;
      store.delete(keys[0]);
      return 1;
    },
  };
}

test('first submission for a (user, pair, side) is never a duplicate', async (t) => {
  const fake = fakeRedisStore();
  t.mock.module('../cache/upstash.ts', { namedExports: { redis: fake } });
  const { checkIdempotency } = await import(`./idempotency.ts?case=${1}`);

  const lock = await checkIdempotency('user-1', 'BTC/USDT', 'buy');
  assert.equal(lock.duplicate, false);
  assert.ok(lock.token);
});

test('a second concurrent submission for the same triple is blocked atomically', async (t) => {
  const fake = fakeRedisStore();
  t.mock.module('../cache/upstash.ts', { namedExports: { redis: fake } });
  const { checkIdempotency } = await import(`./idempotency.ts?case=${2}`);

  // Two "requests" racing to submit the identical trade intent.
  const [first, second] = await Promise.all([
    checkIdempotency('user-2', 'ETH/USDT', 'sell'),
    checkIdempotency('user-2', 'ETH/USDT', 'sell'),
  ]);

  const duplicateCount = [first, second].filter(result => result.duplicate).length;
  assert.equal(duplicateCount, 1, 'exactly one of the two concurrent calls must see a duplicate');
});

test('different pairs for the same user never collide', async (t) => {
  const fake = fakeRedisStore();
  t.mock.module('../cache/upstash.ts', { namedExports: { redis: fake } });
  const { checkIdempotency } = await import(`./idempotency.ts?case=${3}`);

  const btc = await checkIdempotency('user-3', 'BTC/USDT', 'buy');
  const eth = await checkIdempotency('user-3', 'ETH/USDT', 'buy');

  assert.equal(btc.duplicate, false);
  assert.equal(eth.duplicate, false);
});

test('different sides on the same pair never collide', async (t) => {
  const fake = fakeRedisStore();
  t.mock.module('../cache/upstash.ts', { namedExports: { redis: fake } });
  const { checkIdempotency } = await import(`./idempotency.ts?case=${4}`);

  const buy = await checkIdempotency('user-4', 'BTC/USDT', 'buy');
  const sell = await checkIdempotency('user-4', 'BTC/USDT', 'sell');

  assert.equal(buy.duplicate, false);
  assert.equal(sell.duplicate, false);
});

test('a resubmission after the lock is cleared is treated as a fresh attempt, not a duplicate', async (t) => {
  const fake = fakeRedisStore();
  t.mock.module('../cache/upstash.ts', { namedExports: { redis: fake } });
  const { checkIdempotency, clearIdempotency } = await import(`./idempotency.ts?case=${5}`);

  const firstAttempt = await checkIdempotency('user-5', 'SOL/USDT', 'buy');
  assert.equal(firstAttempt.duplicate, false);

  // Simulates: pre-trade simulation / paper execution failed downstream —
  // the caller clears the lock so the user can retry immediately.
  await clearIdempotency('user-5', 'SOL/USDT', 'buy', firstAttempt.token!);

  const retryAttempt = await checkIdempotency('user-5', 'SOL/USDT', 'buy');
  assert.equal(retryAttempt.duplicate, false, 'retry after explicit clear must not be seen as a duplicate');
});

test('the lock sets an expiry so it cannot become a permanent block', async (t) => {
  const seenOptions: Array<{ nx?: boolean; ex?: number }> = [];
  const fake = fakeRedisStore();
  const spySet = fake.set.bind(fake);
  fake.set = async (key, value, opts) => {
    if (opts) seenOptions.push(opts);
    return spySet(key, value, opts);
  };
  t.mock.module('../cache/upstash.ts', { namedExports: { redis: fake } });
  const { checkIdempotency } = await import(`./idempotency.ts?case=${6}`);

  await checkIdempotency('user-6', 'BTC/USDT', 'buy');

  assert.equal(seenOptions.length, 1);
  assert.equal(seenOptions[0].nx, true);
  assert.equal(seenOptions[0].ex, 300);
});

/*
 * USER DECISION LOCK — acquireUserDecisionLock / releaseUserDecisionLock
 *
 * Distinct from checkIdempotency above (which keys on user+pair+side): this
 * lock keys on user ONLY, so it also catches two concurrent decisions for
 * DIFFERENT pairs/sides of the SAME user — the case the idempotency key
 * above cannot see, and the one that lets a portfolio-wide cap (L8 total
 * exposure) be breached by two individually-compliant decisions.
 */

test('acquireUserDecisionLock: the first caller gets the lock, a concurrent second caller for the SAME user is rejected', async (t) => {
  const fake = fakeRedisStore();
  t.mock.module('../cache/upstash.ts', { namedExports: { redis: fake } });
  const { acquireUserDecisionLock } = await import(`./idempotency.ts?case=${7}`);

  const first = await acquireUserDecisionLock('user-7');
  const second = await acquireUserDecisionLock('user-7');

  assert.ok(first, 'the first decision for this user must acquire the lock');
  assert.equal(second, null, 'a second concurrent decision for the SAME user must be rejected, not queued');
});

test('acquireUserDecisionLock: two DIFFERENT users never collide on the same lock', async (t) => {
  const fake = fakeRedisStore();
  t.mock.module('../cache/upstash.ts', { namedExports: { redis: fake } });
  const { acquireUserDecisionLock } = await import(`./idempotency.ts?case=${8}`);

  const userA = await acquireUserDecisionLock('user-8a');
  const userB = await acquireUserDecisionLock('user-8b');

  assert.ok(userA);
  assert.ok(userB, 'a different user must never be blocked by another user\'s in-flight decision');
});

test('releaseUserDecisionLock frees the lock for an immediate next decision of the same user', async (t) => {
  const fake = fakeRedisStore();
  t.mock.module('../cache/upstash.ts', { namedExports: { redis: fake } });
  const { acquireUserDecisionLock, releaseUserDecisionLock } = await import(`./idempotency.ts?case=${9}`);

  const first = await acquireUserDecisionLock('user-9');
  assert.ok(first);

  await releaseUserDecisionLock('user-9', first!);

  const second = await acquireUserDecisionLock('user-9');
  assert.ok(second, 'releasing must let the next decision for this user through immediately');
});

test('a stale owner cannot delete a successor lock after expiry', async (t) => {
  const fake = fakeRedisStore();
  t.mock.module('../cache/upstash.ts', { namedExports: { redis: fake } });
  const { acquireUserDecisionLock, releaseUserDecisionLock } = await import(`./idempotency.ts?case=${10}`);
  const stale = await acquireUserDecisionLock('user-10');
  assert.ok(stale);
  fake.store.delete('midas:decision-lock:user-10');
  const successor = await acquireUserDecisionLock('user-10');
  assert.ok(successor);
  await releaseUserDecisionLock('user-10', stale!);
  assert.equal(fake.store.get('midas:decision-lock:user-10'), successor);
});
