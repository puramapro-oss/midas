import assert from 'node:assert/strict';
import test from 'node:test';
import { getStripe } from './client.ts';

test('Stripe is initialized lazily and fails closed without a server key', () => {
  const previous = process.env.STRIPE_SECRET_KEY;
  delete process.env.STRIPE_SECRET_KEY;
  try {
    assert.throws(() => getStripe(), /STRIPE_SECRET_KEY manquant/);
  } finally {
    if (previous === undefined) delete process.env.STRIPE_SECRET_KEY;
    else process.env.STRIPE_SECRET_KEY = previous;
  }
});
