import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkoutIdempotencyKey } from './checkout-idempotency';

const requestId = '0fca7502-bb33-4a30-a29f-c75148dbad1b';

test('checkout key is stable for an exact retry and rollback-compatible with the previous binary', () => {
  const first = checkoutIdempotencyKey('user-a', 'pro', 'monthly', requestId);
  assert.equal(checkoutIdempotencyKey('user-a', 'pro', 'monthly', requestId), first);
  assert.equal(first, requestId);
  assert.doesNotMatch(first, /user-a/);
});

test('checkout key changes only when the request intent UUID changes', () => {
  assert.notEqual(
    checkoutIdempotencyKey('user-a', 'pro', 'monthly', requestId),
    checkoutIdempotencyKey('user-a', 'pro', 'monthly', '9acbdfb0-b9d5-42ed-a794-4ffdad817ba1'),
  );
});
