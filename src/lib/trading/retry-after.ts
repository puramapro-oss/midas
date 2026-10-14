// UI scheduling bound, not a financial/plan limit. Never retries a mutation.
export const RETRY_AFTER_CAP_MS = 60_000;
export function retryAfterDelay(value: string | null, receivedAt: number): number | null {
  if (value === null || !Number.isSafeInteger(receivedAt)) return null;
  const text = value.trim();
  if (/^\d+$/.test(text)) {
    // Avoid parsing an unbounded integer, retaining the same capped meaning.
    const seconds = text.replace(/^0+/, '') || '0';
    if (seconds.length > 2) return RETRY_AFTER_CAP_MS;
    return Math.min(Number(seconds) * 1000, RETRY_AFTER_CAP_MS);
  }
  if (!/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} GMT$/.test(text)) return null;
  const timestamp = Date.parse(text);
  if (!Number.isFinite(timestamp) || new Date(timestamp).toUTCString() !== text) return null;
  return Math.min(RETRY_AFTER_CAP_MS, Math.max(0, timestamp - receivedAt));
}
