// =============================================================================
// MIDAS — Rate Limiter
// Rate limiting par plan et par route utilisant Upstash Ratelimit
// =============================================================================

import type { MidasPlan } from '@/types/stripe';
import { redis } from '@/lib/cache/upstash';

// --- Rate Limit Configs par plan ---

interface RateLimitConfig {
  requests: number;
  window: `${number} s` | `${number} m` | `${number} h` | `${number} d`;
}

const PLAN_RATE_LIMITS: Record<MidasPlan, RateLimitConfig> = {
  free: { requests: 30, window: '1 m' },
  pro: { requests: 120, window: '1 m' },
  ultra: { requests: 600, window: '1 m' },
};

// --- Rate Limits par route ---

interface RouteLimitConfig {
  prefix: string;
  free: RateLimitConfig;
  pro: RateLimitConfig;
  ultra: RateLimitConfig;
}

const ROUTE_LIMITS: Record<string, RouteLimitConfig> = {
  '/api/ai/chat': {
    prefix: 'midas:rl:ai:chat',
    free: { requests: 15, window: '1 d' },
    pro: { requests: 200, window: '1 d' },
    ultra: { requests: 10000, window: '1 d' },
  },
  '/api/trade/execute': {
    prefix: 'midas:rl:trade:execute',
    free: { requests: 5, window: '1 d' },
    pro: { requests: 50, window: '1 d' },
    ultra: { requests: 10000, window: '1 d' },
  },
  '/api/exchange/sync': {
    prefix: 'midas:rl:exchange:sync',
    free: { requests: 10, window: '1 m' },
    pro: { requests: 30, window: '1 m' },
    ultra: { requests: 120, window: '1 m' },
  },
  '/api/backtest': {
    prefix: 'midas:rl:backtest',
    free: { requests: 0, window: '1 d' },
    pro: { requests: 10, window: '1 d' },
    ultra: { requests: 100, window: '1 d' },
  },
  '/api/v1': {
    prefix: 'midas:rl:api:v1',
    free: { requests: 0, window: '1 m' },
    pro: { requests: 0, window: '1 m' },
    ultra: { requests: 300, window: '1 m' },
  },
};

const RATE_LIMIT = `-- midas-rate-limit-v1
local count = redis.call('INCR', KEYS[1])
if count == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
return {count, redis.call('TTL', KEYS[1])}`;

function windowSeconds(window: RateLimitConfig['window']): number {
  const match = /^(\d+) ([smhd])$/.exec(window);
  if (!match) throw new Error('Invalid rate limit window');
  const amount = Number(match[1]);
  return amount * ({ s: 1, m: 60, h: 3600, d: 86400 }[match[2]] ?? 0);
}

async function applyLimit(prefix: string, userId: string, config: RateLimitConfig): Promise<RateLimitResult> {
  const seconds = windowSeconds(config.window);
  try {
    const result = await redis.eval<[number, number]>(RATE_LIMIT, [`${prefix}:${userId}`], [seconds]);
    if (!Array.isArray(result) || result.length !== 2 || !result.every(Number.isSafeInteger) ||
        result[0] < 1 || result[1] < 0 || result[1] > seconds) throw new Error('Invalid Redis response');
    const [count, ttl] = result;
    return {
      allowed: count <= config.requests,
      limit: config.requests,
      remaining: Math.max(0, config.requests - count),
      reset: Date.now() + Math.max(0, ttl) * 1000,
    };
  } catch {
    return { allowed: false, limit: config.requests, remaining: 0, reset: 0 };
  }
}

// --- Public API ---

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  reset: number;
}

/**
 * Verifie le rate limit global pour un utilisateur selon son plan
 */
export async function checkRateLimit(
  userId: string,
  plan: MidasPlan
): Promise<RateLimitResult> {
  const config = PLAN_RATE_LIMITS[plan];
  return applyLimit(`midas:rl:global:${plan}`, userId, config);
}

/**
 * Verifie le rate limit pour une route specifique selon le plan
 */
export async function checkRouteRateLimit(
  userId: string,
  route: string,
  plan: MidasPlan
): Promise<RateLimitResult> {
  const routeConfig = ROUTE_LIMITS[route];

  // Pas de config specifique pour cette route => utiliser le global
  if (!routeConfig) {
    return checkRateLimit(userId, plan);
  }

  const planConfig = routeConfig[plan];

  // 0 requests = fonctionnalite non disponible pour ce plan
  if (planConfig.requests === 0) {
    return {
      allowed: false,
      limit: 0,
      remaining: 0,
      reset: 0,
    };
  }

  return applyLimit(routeConfig.prefix, userId, planConfig);
}

/**
 * Retourne les headers HTTP de rate limit
 */
export function rateLimitHeaders(result: RateLimitResult): Record<string, string> {
  return {
    'X-RateLimit-Limit': String(result.limit),
    'X-RateLimit-Remaining': String(result.remaining),
    'X-RateLimit-Reset': String(result.reset),
    ...(result.allowed ? {} : { 'Retry-After': String(Math.max(1, Math.ceil((result.reset - Date.now()) / 1000))) }),
  };
}
