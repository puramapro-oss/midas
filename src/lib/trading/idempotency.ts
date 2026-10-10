// =============================================================================
// MIDAS — Idempotency Guard
// Prevent duplicate trade execution using a 5-minute Redis lock
// =============================================================================

import { redis } from '../cache/upstash.ts';

const IDEMPOTENCY_TTL_SECONDS = 300; // 5 minutes
const KEY_PREFIX = 'midas:idempotency:';

function buildKey(userId: string, pair: string, side: 'buy' | 'sell'): string {
  return `${KEY_PREFIX}${userId}:${pair}:${side}`;
}

/**
 * Check if a trade has already been submitted recently.
 * Returns true if a duplicate is detected (trade should be BLOCKED).
 * Returns false if no duplicate (trade can proceed).
 *
 * Uses a single atomic SET NX EX: no fixed-bucket boundary (a submission at
 * 299.9s and one at 300.1s would get different bucket keys and both pass
 * under a bucketed scheme — this is a true sliding window) and no window
 * where the key exists without a TTL (a crash between INCR and EXPIRE used
 * to leave a lock that never expired).
 */
export async function checkIdempotency(
  userId: string,
  pair: string,
  side: 'buy' | 'sell'
): Promise<boolean> {
  const key = buildKey(userId, pair, side);
  const result = await redis.set(key, 1, { nx: true, ex: IDEMPOTENCY_TTL_SECONDS });

  // Upstash SET returns "OK" when NX succeeded (first submission), null when
  // the key already existed (duplicate).
  return result === null;
}

/**
 * Generate a unique idempotency key for an order.
 * Used for exchange-level dedup (e.g., ccxt order placement).
 */
export function generateIdempotencyKey(
  userId: string,
  pair: string,
  side: 'buy' | 'sell',
  timestamp: number
): string {
  const bucket = Math.floor(timestamp / (IDEMPOTENCY_TTL_SECONDS * 1000));
  return `${userId}-${pair}-${side}-${bucket}`;
}

/**
 * Clear idempotency lock for a specific trade combination.
 * Useful after a failed trade that should be retried.
 */
export async function clearIdempotency(
  userId: string,
  pair: string,
  side: 'buy' | 'sell'
): Promise<void> {
  await redis.del(buildKey(userId, pair, side));
}

const DECISION_LOCK_TTL_SECONDS = 20; // covers one simulate()+executePaperTrade() round-trip
const DECISION_LOCK_PREFIX = 'midas:decision-lock:';

/**
 * Per-user mutex around risk evaluation + execution — distinct from
 * checkIdempotency above, which only catches an identical (pair, side)
 * resubmission. The risk gates (L6/L7/L8 in risk-levels.ts) read a snapshot
 * of the user's open positions/history; two concurrent decisions for the
 * SAME user on DIFFERENT pairs or opposite sides both read that snapshot as
 * valid even though executing both together can breach a portfolio-wide cap
 * (e.g. L8 total exposure) that no single decision would breach alone.
 * Serializing the whole risk-check-then-execute window per user closes that
 * race. Returns true if the lock was acquired (caller must release it).
 */
export async function acquireUserDecisionLock(userId: string): Promise<boolean> {
  const result = await redis.set(`${DECISION_LOCK_PREFIX}${userId}`, 1, {
    nx: true,
    ex: DECISION_LOCK_TTL_SECONDS,
  });
  return result !== null;
}

export async function releaseUserDecisionLock(userId: string): Promise<void> {
  await redis.del(`${DECISION_LOCK_PREFIX}${userId}`);
}
