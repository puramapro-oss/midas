import { Redis } from '@upstash/redis';
import { randomUUID } from 'node:crypto';

const PREFIX = 'midas:';

let _redis: Redis | null = null;
function getRedis(): Redis {
  if (_redis) return _redis;
  const url = process.env.UPSTASH_REDIS_REST_URL?.trim();
  const token = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  if (!url || !token || !url.startsWith('https://')) {
    throw new Error('Upstash Redis env vars missing or invalid');
  }
  _redis = new Redis({ url, token });
  return _redis;
}

// Proxy that lazy-instantiates the client only on first method call
export const redis = new Proxy({} as Redis, {
  get(_target, prop: string) {
    const client = getRedis() as unknown as Record<string, unknown>;
    const value = client[prop];
    return typeof value === 'function' ? value.bind(client) : value;
  },
});

function prefixKey(key: string): string {
  return `${PREFIX}${key}`;
}

export type CacheOptions = { signal?: AbortSignal; timeoutMs?: number };
const MAX_CACHE_MS = 10_000;
const generationKey = (key: string) => `${PREFIX}cache-generation:${key}`;

// The latest atomic reservation wins, not a guessed business timestamp. All
// publications/invalidation through these wrappers participate in the protocol.
// Direct redis/increment keys (quotas and idempotency) are outside this protocol.
const RESERVE = `-- midas-cache-reserve-v1
local value = redis.call('GET', KEYS[1])
if value and value ~= 'null' then return {1, value} end
redis.call('SET', KEYS[2], ARGV[1], 'PX', ARGV[2])
return {0}`;
const PUBLISH = `-- midas-cache-publish-v1
if redis.call('GET', KEYS[2]) ~= ARGV[1] then return 0 end
redis.call('SET', KEYS[1], ARGV[2], 'EX', ARGV[3])
redis.call('DEL', KEYS[2])
return 1`;
const REPLACE = `-- midas-cache-replace-v1
if tonumber(ARGV[2]) > 0 then redis.call('SET', KEYS[1], ARGV[1], 'EX', ARGV[2])
else redis.call('SET', KEYS[1], ARGV[1]) end
redis.call('DEL', KEYS[2])
return 1`;

function serialized(value: unknown): string {
  const json = JSON.stringify(value);
  if (json === undefined) throw new Error('Cache value is not serializable');
  return json;
}
function validTtl(ttl: number) {
  if (!Number.isSafeInteger(ttl) || ttl <= 0) throw new Error('Invalid cache TTL');
}
async function cacheOperation<T>(options: CacheOptions, run: (client: Redis, signal: AbortSignal, remaining: () => number) => Promise<T>): Promise<T> {
  const timeoutMs = options.timeoutMs ?? MAX_CACHE_MS;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > MAX_CACHE_MS) throw new Error('Invalid cache timeout');
  const controller = new AbortController();
  const cancel = () => controller.abort(new Error('Cache operation cancelled'));
  if (options.signal?.aborted) cancel();
  options.signal?.addEventListener('abort', cancel, { once: true });
  const deadline = performance.now() + timeoutMs;
  const timer = setTimeout(() => controller.abort(new Error('Cache operation timed out')), timeoutMs);
  let onAbort: () => void = () => {};
  try {
    controller.signal.throwIfAborted();
    const url = process.env.UPSTASH_REDIS_REST_URL?.trim();
    const token = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
    if (!url || !token || !url.startsWith('https://')) throw new Error('Upstash Redis env vars missing or invalid');
    // No replay of a reservation after a newer generation expires. The SDK's
    // retry:false still makes a retry; explicit retries:0 means one attempt.
    // A signal factory is required by the installed SDK to reject an abort.
    const client = new Redis({ url, token, retry: { retries: 0 }, enableAutoPipelining: false, signal: () => controller.signal });
    const remaining = () => {
      controller.signal.throwIfAborted();
      const ms = Math.floor(deadline - performance.now());
      if (ms <= 0) { controller.abort(new Error('Cache operation timed out')); controller.signal.throwIfAborted(); }
      return ms;
    };
    const aborted = new Promise<never>((_resolve, reject) => {
      onAbort = () => reject(controller.signal.reason);
      controller.signal.addEventListener('abort', onAbort, { once: true });
    });
    const result = await Promise.race([run(client, controller.signal, remaining), aborted]);
    remaining();
    return result;
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', cancel);
    controller.signal.removeEventListener('abort', onAbort);
  }
}

export async function cacheGet<T>(key: string, options: CacheOptions = {}): Promise<T | null> {
  return cacheOperation(options, async client => (await client.get<T>(prefixKey(key))) ?? null);
}

export async function cacheSet<T>(key: string, value: T, ttlSeconds?: number, options: CacheOptions = {}): Promise<void> {
  if (ttlSeconds !== undefined) validTtl(ttlSeconds);
  await cacheOperation(options, async client => { await client.eval(REPLACE, [prefixKey(key), generationKey(key)], [serialized(value), ttlSeconds ?? 0]); });
}

export async function cacheDelete(key: string, options: CacheOptions = {}): Promise<void> {
  await cacheOperation(options, async client => { await client.del(prefixKey(key), generationKey(key)); });
}

export async function cacheGetOrSet<T>(
  key: string,
  fetcher: (signal: AbortSignal) => Promise<T>,
  ttlSeconds: number,
  options: CacheOptions = {},
): Promise<T> {
  validTtl(ttlSeconds);
  return cacheOperation(options, async (client, signal, remaining) => {
    const keys = [prefixKey(key), generationKey(key)];
    const token = randomUUID();
    const reservation = await client.eval<[string, number], [number, T?]>(RESERVE, keys, [token, remaining()]);
    remaining();
    if (reservation[0] === 1) return reservation[1] as T;
    const fresh = await fetcher(signal);
    remaining();
    const published = await client.eval<[string, string, number], number>(PUBLISH, keys, [token, serialized(fresh), ttlSeconds]);
    remaining();
    if (published === 1) return fresh;
    const winner = await client.get<T>(keys[0]);
    remaining();
    if (winner === null) throw new Error('Cache generation expired or superseded');
    return winner;
  });
}

export async function cacheIncrement(key: string, ttlSeconds?: number): Promise<number> {
  const prefixed = prefixKey(key);
  const value = await redis.incr(prefixed);
  if (ttlSeconds && value === 1) {
    await redis.expire(prefixed, ttlSeconds);
  }
  return value;
}
