import test, { mock } from 'node:test';
import assert from 'node:assert/strict';

let response: unknown = [1, 60];
let failure: Error | null = null;
const calls: Array<{ script: string; keys: string[]; args: unknown[] }> = [];

mock.module('@/lib/cache/upstash', { namedExports: {
  redis: { eval: async (script: string, keys: string[], args: unknown[]) => {
    calls.push({ script, keys, args });
    if (failure) throw failure;
    return response;
  } },
} });

const { checkRateLimit, checkRouteRateLimit } = await import('./rate-limiter.ts');

test.beforeEach(() => { response = [1, 60]; failure = null; calls.length = 0; });

test('rate limit uses one atomic Redis script and returns the verified allowance', async () => {
  const result = await checkRateLimit('account-a', 'free');
  assert.deepEqual({ allowed: result.allowed, limit: result.limit, remaining: result.remaining },
    { allowed: true, limit: 30, remaining: 29 });
  assert.equal(calls.length, 1);
  assert.match(calls[0].script, /redis\.call\('INCR'/);
  assert.deepEqual(calls[0].keys, ['midas:rl:global:free:account-a']);
  assert.deepEqual(calls[0].args, [60]);
});

test('rate limit refuses an exhausted allowance', async () => {
  response = [31, 42];
  const result = await checkRateLimit('account-a', 'free');
  assert.equal(result.allowed, false);
  assert.equal(result.remaining, 0);
  assert.ok(result.reset > Date.now());
});

test('Redis outage or malformed atomic response fails closed', async () => {
  failure = new Error('private transport detail');
  assert.deepEqual(await checkRateLimit('account-a', 'free'),
    { allowed: false, limit: 30, remaining: 0, reset: 0 });
  failure = null;
  response = ['not-a-count'];
  assert.deepEqual(await checkRateLimit('account-a', 'free'),
    { allowed: false, limit: 30, remaining: 0, reset: 0 });
});

test('a route unavailable to the plan refuses without touching Redis', async () => {
  assert.deepEqual(await checkRouteRateLimit('account-a', '/api/backtest', 'free'),
    { allowed: false, limit: 0, remaining: 0, reset: 0 });
  assert.equal(calls.length, 0);
});
