import test from 'node:test';
import assert from 'node:assert/strict';
import { withRetry, computeBackoffDelayMs, DEFAULT_RETRY_POLICY } from './retry.ts';
import { BrokerConnectionError, BrokerValidationError } from './errors.ts';

const noSleep = async () => {};

test('withRetry returns the result on first success without sleeping', async () => {
  let calls = 0;
  const result = await withRetry(async () => { calls += 1; return 'ok'; }, { sleep: noSleep });
  assert.equal(result, 'ok');
  assert.equal(calls, 1);
});

test('withRetry retries a retryable error up to maxAttempts then succeeds', async () => {
  let calls = 0;
  const result = await withRetry(async () => {
    calls += 1;
    if (calls < 3) throw new BrokerConnectionError('transient');
    return 'recovered';
  }, { sleep: noSleep });
  assert.equal(result, 'recovered');
  assert.equal(calls, 3);
});

test('withRetry throws immediately on a non-retryable error (no wasted attempts)', async () => {
  let calls = 0;
  await assert.rejects(
    withRetry(async () => { calls += 1; throw new BrokerValidationError('bad input'); }, { sleep: noSleep }),
    BrokerValidationError,
  );
  assert.equal(calls, 1);
});

test('withRetry exhausts maxAttempts and throws the last error', async () => {
  let calls = 0;
  await assert.rejects(
    withRetry(async () => { calls += 1; throw new BrokerConnectionError('still down'); }, {
      sleep: noSleep,
      policy: { ...DEFAULT_RETRY_POLICY, maxAttempts: 3 },
    }),
    BrokerConnectionError,
  );
  assert.equal(calls, 3);
});

test('computeBackoffDelayMs grows with attempt and stays within maxDelayMs', () => {
  const policy = DEFAULT_RETRY_POLICY;
  const d0 = computeBackoffDelayMs(0, policy, () => 0.5);
  const d3 = computeBackoffDelayMs(3, policy, () => 0.5);
  assert.ok(d0 < d3);
  const dCap = computeBackoffDelayMs(20, policy, () => 0.5);
  assert.ok(dCap <= policy.maxDelayMs * 1.2);
});
