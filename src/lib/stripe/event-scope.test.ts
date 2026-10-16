import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isMidasStripeObject } from './event-scope.ts';

test('accepts explicit MIDAS attribution on checkout, subscription and both invoice schemas', () => {
  for (const object of [
    { metadata: { app: 'midas', app_slug: 'midas' } },
    { parent: { subscription_details: { metadata: { app: 'midas' } } } },
    { subscription_details: { metadata: { app_slug: 'midas' } } },
  ]) assert.equal(isMidasStripeObject(object), true);
});

test('rejects missing, foreign, malformed and contradictory app attribution', () => {
  for (const object of [null, {}, { metadata: { app: 'other' } }, { metadata: { app: true } },
    { metadata: { app: 'midas', app_id: 'other' } },
    { metadata: { app: 'midas' }, parent: { subscription_details: { metadata: { app: 'other' } } } },
  ]) assert.equal(isMidasStripeObject(object), false);
});
