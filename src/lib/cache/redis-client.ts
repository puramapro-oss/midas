import { readFileSync } from 'node:fs';
import { createClient, type RedisClientType } from 'redis';
import { Redis as UpstashRedis } from '@upstash/redis';

export type RedisSetOptions = { nx?: boolean; ex?: number };

export interface RedisClient {
  get<T = unknown>(key: string): Promise<T | null>;
  set(key: string, value: unknown, options?: RedisSetOptions): Promise<string | null>;
  del(...keys: string[]): Promise<number>;
  incr(key: string): Promise<number>;
  expire(key: string, seconds: number): Promise<number | boolean>;
  lpush(key: string, value: string): Promise<number>;
  ltrim(key: string, start: number, stop: number): Promise<string | 'OK'>;
  lrange(key: string, start: number, stop: number): Promise<string[]>;
  ping(): Promise<string>;
  eval<T = unknown>(script: string, keys: string[], args: Array<string | number>): Promise<T>;
}

let nativeClient: RedisClientType | null = null;
let nativeConnect: Promise<RedisClientType> | null = null;

function secretFromFile(path: string | undefined): string | undefined {
  if (!path?.trim()) return undefined;
  const value = readFileSync(path.trim(), 'utf8').trim();
  if (!value) throw new Error('Redis password file is empty');
  return value;
}

async function connectedNativeClient(): Promise<RedisClientType> {
  if (nativeClient?.isReady) return nativeClient;
  if (nativeConnect) return nativeConnect;
  const url = process.env.REDIS_URL?.trim();
  if (!url || (!url.startsWith('redis://') && !url.startsWith('rediss://'))) {
    throw new Error('REDIS_URL is missing or invalid');
  }
  const password = secretFromFile(process.env.REDIS_PASSWORD_FILE) ?? process.env.REDIS_PASSWORD?.trim();
  if (!password) throw new Error('Redis authentication is not configured');
  const client = createClient({
    url,
    username: process.env.REDIS_USERNAME?.trim() || 'midas',
    password,
    socket: {
      connectTimeout: 5_000,
      reconnectStrategy: (retries) => retries >= 5 ? new Error('Redis reconnect limit reached') : Math.min(100 * 2 ** retries, 2_000),
    },
  });
  client.on('error', () => undefined);
  nativeConnect = client.connect().then(() => {
    nativeClient = client as RedisClientType;
    return nativeClient;
  }).finally(() => { nativeConnect = null; });
  return nativeConnect;
}

function encode(value: unknown): string {
  return typeof value === 'string' ? value : JSON.stringify(value);
}

function decode<T>(value: string | null): T | null {
  if (value === null) return null;
  try { return JSON.parse(value) as T; } catch { return value as T; }
}

const nativeAdapter: RedisClient = {
  async get<T>(key: string) { return decode<T>(await (await connectedNativeClient()).get(key)); },
  async set(key, value, options = {}) {
    return (await connectedNativeClient()).set(key, encode(value), {
      ...(options.nx ? { NX: true as const } : {}),
      ...(options.ex ? { EX: options.ex } : {}),
    });
  },
  async del(...keys) { return (await connectedNativeClient()).del(keys); },
  async incr(key) { return (await connectedNativeClient()).incr(key); },
  async expire(key, seconds) { return (await connectedNativeClient()).expire(key, seconds); },
  async lpush(key, value) { return (await connectedNativeClient()).lPush(key, value); },
  async ltrim(key, start, stop) { return (await connectedNativeClient()).lTrim(key, start, stop); },
  async lrange(key, start, stop) { return (await connectedNativeClient()).lRange(key, start, stop); },
  async ping() { return (await connectedNativeClient()).ping(); },
  async eval<T = unknown>(script: string, keys: string[], args: Array<string | number>): Promise<T> {
    return (await connectedNativeClient()).eval(script, {
      keys,
      arguments: args.map(String),
    }) as T;
  },
};

type LegacyTransportOptions = { signal?: () => AbortSignal };

function upstashAdapter(options: LegacyTransportOptions = {}): RedisClient {
  const url = process.env.UPSTASH_REDIS_REST_URL?.trim();
  const token = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  if (!url || !token || !url.startsWith('https://')) throw new Error('Redis is not configured');
  return new UpstashRedis({
    url,
    token,
    retry: { retries: 0 },
    enableAutoPipelining: false,
    ...(options.signal ? { signal: options.signal } : {}),
  }) as unknown as RedisClient;
}

export function getRedisClient(options: LegacyTransportOptions = {}): RedisClient {
  return process.env.REDIS_URL?.trim() ? nativeAdapter : upstashAdapter(options);
}
