import assert from 'node:assert/strict';
import test from 'node:test';
import { retryAfterDelay, RETRY_AFTER_CAP_MS } from './retry-after.ts';
test('Retry-After accepts seconds or strict HTTP dates and bounds overflow without inventing a delay', () => {
  const now = Date.parse('2026-10-14T00:00:00Z');
  assert.equal(retryAfterDelay('2', now), 2000);
  assert.equal(retryAfterDelay('Wed, 14 Oct 2026 00:00:03 GMT', now), 3000);
  assert.equal(retryAfterDelay('9'.repeat(1000), now), RETRY_AFTER_CAP_MS);
  assert.equal(retryAfterDelay('0'.repeat(1000) + '2', now), 2000);
  assert.equal(retryAfterDelay('Wed, 14 Oct 2026 00:00:00 GMT', now + 1000), 0);
  for (const value of [null, '', '-1', '1.5', 'tomorrow', '2026-10-14', 'Mon, 14 Oct 2026 00:00:03 GMT']) assert.equal(retryAfterDelay(value, now), null);
});
