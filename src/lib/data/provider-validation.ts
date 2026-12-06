import { readPublicJSON, type ReadOptions, type ReadResult } from './read-transport.ts';

/** Provider bodies/URLs may contain credentials: expose only lifecycle evidence. */
export class ProviderReadError extends Error {
  readonly state: ReadResult['state'];
  readonly phases: ReadResult['phases'];
  readonly status: number;
  readonly retryAfterMs: number | undefined;
  constructor(read: ReadResult) {
    super(`Provider read ${read.state}: ${read.reason ?? 'unavailable'}`);
    this.state = read.state; this.phases = read.phases;
    this.status = read.status; this.retryAfterMs = read.retry_after_ms;
  }
}
export async function providerJSON(url: string, options: ReadOptions = {}): Promise<unknown> {
  const result = await readPublicJSON(url, options);
  if (result.state !== 'confirmed') throw new ProviderReadError(result);
  return result.body;
}
export function assertRecord(value: unknown): asserts value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Invalid provider object');
}
export function assertFinite(value: unknown, minimum = -Infinity): asserts value is number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < minimum) throw Error('Invalid provider number');
}
export function assertFreshTimestamp(ms: number, maxAgeMs = 300_000, now = Date.now()): void {
  if (!Number.isSafeInteger(ms) || ms <= 0 || ms < now - maxAgeMs || ms > now + 5000) throw Error('Invalid or stale provider timestamp');
}
export function assertDecimal(value: unknown): asserts value is string {
  if (typeof value !== 'string' || !/^\d+(?:\.\d+)?$/.test(value) || !Number.isFinite(Number(value))) throw Error('Invalid provider decimal');
}

/** A semantic refusal is not an empty successful observation. No provider text. */
export function unavailableRead(reason: 'not_configured' | 'invalid_payload' | 'pending_result' | 'incomplete_result' | 'retired_endpoint', state: 'failed' | 'unknown' = 'failed'): never {
  const now = Date.now();
  throw new ProviderReadError({ state, reason, phases: [state], status: 0, body: null, attempts: 0, started_at: now, completed_at: now });
}

export function assertText(value: unknown): asserts value is string {
  if (typeof value !== 'string' || !value.trim()) unavailableRead('invalid_payload');
}

/** Exact duplicate IDs coalesce; contradictory observations never overwrite. */
export function uniqueObservations<T>(items: T[], identity: (item: T) => string): T[] {
  const byId = new Map<string, T>();
  for (const item of items) {
    const id = identity(item); assertText(id);
    const previous = byId.get(id);
    if (previous && JSON.stringify(previous) !== JSON.stringify(item)) unavailableRead('invalid_payload');
    byId.set(id, item);
  }
  return [...byId.values()];
}
