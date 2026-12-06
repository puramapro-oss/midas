// =============================================================================
// MIDAS — Idempotency Guard
// Prevent duplicate trade execution using a 5-minute Redis lock
// =============================================================================
// Legacy rate heuristic, NOT a durable execution receipt. Educational execution
// uses trade_execution_intents and midas_execute_paper_trade (migration 20261011153000).
// Never use this bucket guard to decide whether a timed-out operation committed.

import { redis } from '../cache/upstash.ts';
import { randomUUID } from 'node:crypto';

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
export type LockAcquisition = Readonly<{ duplicate: boolean; token: string | null }>;

export async function checkIdempotency(
  userId: string,
  pair: string,
  side: 'buy' | 'sell'
): Promise<LockAcquisition> {
  const key = buildKey(userId, pair, side);
  const token = randomUUID();
  const result = await redis.set(key, token, { nx: true, ex: IDEMPOTENCY_TTL_SECONDS });

  // Upstash SET returns "OK" when NX succeeded (first submission), null when
  // the key already existed (duplicate).
  if (result === 'OK') return { duplicate: false, token };
  if (result === null) return { duplicate: true, token: null };
  throw new Error('Unexpected Redis lock response');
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
  side: 'buy' | 'sell',
  token: string,
): Promise<void> {
  await compareAndDelete(buildKey(userId, pair, side), token);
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
export async function acquireUserDecisionLock(userId: string): Promise<string | null> {
  const token = randomUUID();
  const result = await redis.set(`${DECISION_LOCK_PREFIX}${userId}`, token, {
    nx: true,
    ex: DECISION_LOCK_TTL_SECONDS,
  });
  if (result === 'OK') return token;
  if (result === null) return null;
  throw new Error('Unexpected Redis lock response');
}

const COMPARE_AND_DELETE = `-- midas-lock-release-v1
if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end
return 0`;

async function compareAndDelete(key: string, token: string): Promise<void> {
  if (!token) throw new Error('Lock token is required');
  await redis.eval<number>(COMPARE_AND_DELETE, [key], [token]);
}

export async function releaseUserDecisionLock(userId: string, token: string): Promise<void> {
  await compareAndDelete(`${DECISION_LOCK_PREFIX}${userId}`, token);
}
