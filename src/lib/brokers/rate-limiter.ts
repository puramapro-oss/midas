// =============================================================================
// MIDAS — Broker connectors: per-broker rate limiting (token bucket)
// =============================================================================

import { BrokerRateLimitError } from './errors.ts';
import type { BrokerKind } from './types.ts';

export interface RateLimiterConfig {
  capacity: number;
  refillPerMs: number;
}

/** Conservative presets — well under each broker's documented public limits. */
export const RATE_LIMIT_PRESETS: Record<BrokerKind, RateLimiterConfig> = {
  binance: { capacity: 1_200, refillPerMs: 1_200 / 60_000 },
  metaapi: { capacity: 60, refillPerMs: 60 / 60_000 },
  fundednext: { capacity: 60, refillPerMs: 60 / 60_000 },
};

export class TokenBucket {
  private readonly config: RateLimiterConfig;
  private tokens: number;
  private lastRefillAt: number;

  constructor(config: RateLimiterConfig, now = Date.now()) {
    this.config = config;
    this.tokens = config.capacity;
    this.lastRefillAt = now;
  }

  private refill(now: number): void {
    const elapsed = Math.max(0, now - this.lastRefillAt);
    this.tokens = Math.min(this.config.capacity, this.tokens + elapsed * this.config.refillPerMs);
    this.lastRefillAt = now;
  }

  /** Throws BrokerRateLimitError with retryAfterMs if not enough tokens are available. */
  consume(weight: number, now = Date.now()): void {
    this.refill(now);
    if (this.tokens < weight) {
      const deficit = weight - this.tokens;
      const retryAfterMs = Math.ceil(deficit / this.config.refillPerMs);
      throw new BrokerRateLimitError(retryAfterMs);
    }
    this.tokens -= weight;
  }

  availableTokens(now = Date.now()): number {
    this.refill(now);
    return this.tokens;
  }
}

export function createBrokerRateLimiter(kind: BrokerKind): TokenBucket {
  return new TokenBucket(RATE_LIMIT_PRESETS[kind]);
}
