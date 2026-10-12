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
