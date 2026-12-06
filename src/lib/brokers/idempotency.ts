// =============================================================================
// MIDAS — Broker connectors: idempotency keys & duplicate prevention
// =============================================================================

import { createHash } from 'crypto';

/**
 * Deterministic clientOrderId: same (userId, decisionId, attempt) always
 * produces the same key, so a retried submission is recognized as a
 * duplicate by the broker (and by our own IdempotencyStore) instead of
 * opening a second position.
 */
export function generateClientOrderId(userId: string, decisionId: string, attempt = 0): string {
  const hash = createHash('sha256')
    .update(`${userId}:${decisionId}:${attempt}`)
    .digest('hex')
    .slice(0, 24);
  return `MIDAS-${hash}`;
}

export interface IdempotencyStore {
  /** Returns true if the key was newly reserved, false if it already existed. */
  reserve(clientOrderId: string): Promise<boolean>;
  record(clientOrderId: string, brokerOrderId: string): Promise<void>;
  getBrokerOrderId(clientOrderId: string): Promise<string | null>;
}

export class InMemoryIdempotencyStore implements IdempotencyStore {
  private readonly reserved = new Map<string, string | null>();

  async reserve(clientOrderId: string): Promise<boolean> {
    if (this.reserved.has(clientOrderId)) return false;
    this.reserved.set(clientOrderId, null);
    return true;
  }

  async record(clientOrderId: string, brokerOrderId: string): Promise<void> {
    this.reserved.set(clientOrderId, brokerOrderId);
  }

  async getBrokerOrderId(clientOrderId: string): Promise<string | null> {
    return this.reserved.get(clientOrderId) ?? null;
  }
}
