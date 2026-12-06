import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import type Stripe from 'stripe';

mock.module('@/lib/stripe/plans', { namedExports: {
  PLANS: { free: { limits: { dailyQuestions: 3 } }, pro: { limits: { dailyQuestions: 50 } } },
  getPlanByPriceId: (id: string) => id === 'price_known' ? { plan: 'pro', period: 'monthly' } : null,
} });
const { handleSubscriptionEvent } = await import('./handlers-subscription.ts');
const subscription = { id: 'sub_test', customer: 'cus_test', status: 'active', metadata: { app: 'midas', user_id: 'user-a' },
  items: { data: [{ price: { id: 'price_known' } }] } } as unknown as Stripe.Subscription;

function setup(current: Stripe.Subscription | Error, trancheFailure = false) {
  const writes: Array<{ table: string; data: Record<string, unknown> }> = [];
  const db = { from: (table: string) => {
    let update: Record<string, unknown> | undefined;
    const query = { select: () => query, eq: () => query,
      maybeSingle: async () => ({ data: table === 'profiles' ? { id: 'user-a', stripe_customer_id: 'cus_test' } : null, error: null }),
      update: (data: Record<string, unknown>) => { update = data; return query; },
      upsert: async (data: Record<string, unknown>) => { writes.push({ table, data }); return { error: null }; },
      then: (resolve: (r: unknown) => void) => { if (update) writes.push({ table, data: update });
        resolve({ error: table === 'prime_tranches' && trancheFailure ? { code: 'synthetic' } : null }); },
    }; return query;
  } } as unknown as Parameters<typeof handleSubscriptionEvent>[2];
  const stripe = { subscriptions: { retrieve: async (id: string) => {
    assert.equal(id, subscription.id); if (current instanceof Error) throw current; return current;
  } } } as unknown as Stripe;
  return { db, stripe, writes };
}
test('a delayed active event cannot reactivate a canceled subscription', async () => {
  const { db, stripe, writes } = setup({ ...subscription, status: 'canceled' });
  await handleSubscriptionEvent(subscription, stripe, db);
  assert.equal(writes.find(w => w.table === 'subscriptions')?.data.status, 'canceled');
  assert.equal(writes.find(w => w.table === 'profiles')?.data.plan, 'free');
});
test('an unavailable provider causes a retry with no fallback writes', async () => {
  const { db, stripe, writes } = setup(new Error('provider unavailable'));
  await assert.rejects(handleSubscriptionEvent(subscription, stripe, db)); assert.deepEqual(writes, []);
});
test('current state must keep the signed event customer, subscriber and subscription identity', async () => {
  for (const change of [{ customer: 'cus_other' }, { id: 'sub_other' },
    { metadata: { app: 'midas', user_id: 'user-other' } }, { metadata: { app: 'another-app', user_id: 'user-a' } }]) {
    const { db, stripe, writes } = setup({ ...subscription, ...change });
    await assert.rejects(handleSubscriptionEvent(subscription, stripe, db), /SUBSCRIPTION_OWNER_MISMATCH/);
    assert.deepEqual(writes, []);
  }
});
test('a failed prime revocation is retryable after durable entitlement revocation', async () => {
  const { db, stripe, writes } = setup({ ...subscription, status: 'canceled' }, true);
  await assert.rejects(handleSubscriptionEvent(subscription, stripe, db), /SUBSCRIPTION_PERSISTENCE_FAILED/);
  assert.equal(writes[0].data.status, 'canceled');
});
