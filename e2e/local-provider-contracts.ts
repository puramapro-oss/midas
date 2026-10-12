import { expect, type APIResponse } from '@playwright/test';

// The local proof intentionally denies provider I/O. Unavailable is not LIVE.
export async function expectUnavailablePrices(response: APIResponse) {
  expect(response.status()).toBe(503);
  expect(response.headers()['cache-control']).toBe('no-store');
  const body = await response.json();
  expect(body).toMatchObject({ prices: null, source: 'coingecko', currency: 'USD', indicative: true,
    unavailable_reason: 'network_error', error: 'Prix indicatifs indisponibles',
    read: { state: 'unknown', reason: 'network_error', status: 0, attempts: 1, phases: ['sent', 'unknown'] } });
  expect(Number.isSafeInteger(body.fetched_at)).toBe(true);
  expect(Number.isSafeInteger(body.request_started_at)).toBe(true);
  expect(body.fetched_at).toBe(body.read.completed_at);
  expect(body.request_started_at).toBe(body.read.started_at);
  expect(body.fetched_at).toBeGreaterThanOrEqual(body.request_started_at);
}
