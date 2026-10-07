import test from 'node:test';
import assert from 'node:assert/strict';
import { TokenBucket } from './rate-limiter.ts';
import { BrokerRateLimitError } from './errors.ts';

test('consume succeeds while tokens are available', () => {
  const bucket = new TokenBucket({ capacity: 5, refillPerMs: 0 }, 0);
  bucket.consume(1, 0);
  bucket.consume(4, 0);
  assert.equal(bucket.availableTokens(0), 0);
});

test('consume throws BrokerRateLimitError once the bucket is empty', () => {
  const bucket = new TokenBucket({ capacity: 2, refillPerMs: 0 }, 0);
  bucket.consume(2, 0);
  assert.throws(() => bucket.consume(1, 0), BrokerRateLimitError);
});

test('tokens refill over time, bounded by capacity', () => {
  const bucket = new TokenBucket({ capacity: 10, refillPerMs: 1 }, 0);
  bucket.consume(10, 0);
  assert.equal(bucket.availableTokens(5), 5);
  assert.equal(bucket.availableTokens(100), 10);
});

test('BrokerRateLimitError reports a positive retryAfterMs', () => {
  const bucket = new TokenBucket({ capacity: 1, refillPerMs: 1 / 1000 }, 0);
  bucket.consume(1, 0);
  try {
    bucket.consume(1, 0);
    assert.fail('expected BrokerRateLimitError');
  } catch (error) {
    assert.ok(error instanceof BrokerRateLimitError);
    assert.ok(error.retryAfterMs > 0);
  }
});
