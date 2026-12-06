// =============================================================================
// MIDAS — Broker connectors: retry with exponential backoff + jitter
// Never retries an order submission without an idempotency key already
// reserved upstream (see idempotency.ts) — an ambiguous order state must
// never be resolved by blindly resending.
// =============================================================================

import { BrokerError } from './errors.ts';

export interface RetryPolicy {
  maxAttempts: number;
  baseDelayMs: number;
  maxDelayMs: number;
  isRetryable: (error: unknown) => boolean;
}

export const DEFAULT_RETRY_POLICY: RetryPolicy = {
  maxAttempts: 4,
  baseDelayMs: 200,
  maxDelayMs: 5_000,
  isRetryable: (error) => error instanceof BrokerError && error.retryable,
};

export function computeBackoffDelayMs(attempt: number, policy: RetryPolicy, randomFn: () => number = Math.random): number {
  const exponential = Math.min(policy.baseDelayMs * 2 ** attempt, policy.maxDelayMs);
  const jitter = exponential * 0.2 * randomFn();
  return Math.round(exponential - exponential * 0.1 + jitter);
}

export interface WithRetryOptions {
  policy?: RetryPolicy;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
}

const defaultSleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export async function withRetry<T>(fn: (attempt: number) => Promise<T>, options: WithRetryOptions = {}): Promise<T> {
  const policy = options.policy ?? DEFAULT_RETRY_POLICY;
  const sleep = options.sleep ?? defaultSleep;
  const random = options.random ?? Math.random;

  let lastError: unknown;
  for (let attempt = 0; attempt < policy.maxAttempts; attempt += 1) {
    try {
      return await fn(attempt);
    } catch (error) {
      lastError = error;
      const isLastAttempt = attempt === policy.maxAttempts - 1;
      if (isLastAttempt || !policy.isRetryable(error)) {
        throw error;
      }
      await sleep(computeBackoffDelayMs(attempt, policy, random));
    }
  }
  throw lastError;
}
