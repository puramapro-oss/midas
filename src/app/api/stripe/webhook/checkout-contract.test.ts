import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import type Stripe from 'stripe';

mock.module('@/lib/stripe/plans', { namedExports: {
  PLANS: { free: { limits: { dailyQuestions: 5 } }, pro: { limits: { dailyQuestions: 150 } } },
  getPlanByPriceId: () => ({ plan: 'pro', period: 'monthly' }),
} });
mock.module('@/lib/commission-engine', { namedExports: { dispatchCommissionsFromStripeInvoice: () => { throw new Error('unexpected commission'); } } });
mock.module('@/lib/karma/dispatch', { namedExports: { dispatchKarmaSplit: () => { throw new Error('unexpected split'); } } });
const { handleCheckoutCompleted } = await import('./handlers-payment.ts');
const { handleCheckoutCompletedFulfillment } = await import('../../internal/stripe-fulfillment/handlers-fulfillment.ts');
const session = { id: 'cs_fixture', customer: 'cus_a', subscription: 'sub_a', status: 'complete',
  payment_status: 'unpaid', metadata: { app: 'midas', user_id: 'user-a' }, amount_total: 3900 } as unknown as Stripe.Checkout.Session;
const subscription = { id: 'sub_a', customer: 'cus_a', status: 'incomplete',
  metadata: { app: 'midas', user_id: 'user-a' }, items: { data: [{ price: { id: 'price_known' } }] } } as unknown as Stripe.Subscription;

function fixtures(sub = subscription) {
  const writes: Array<Record<string, unknown>> = [];
  const stripe = { subscriptions: { retrieve: async () => sub } } as unknown as Stripe;
  const db = { from: (table: string) => {
    assert.ok(['profiles', 'subscriptions'].includes(table), 'no financial side effect without paid active subscription');
    const query = {
      select: () => query, eq: () => query,
      maybeSingle: async () => ({ data: table === 'profiles' ? { id: 'user-a', stripe_customer_id: 'cus_a' } : null, error: null }),
      upsert: async (data: Record<string, unknown>) => { writes.push(data); return { error: null }; },
      update: (data: Record<string, unknown>) => { writes.push(data); return query; },
      then: (resolve: (result: unknown) => void) => resolve({ error: null }),
    }; return query;
  } } as unknown as Parameters<typeof handleCheckoutCompleted>[2];
  return { stripe, db, writes };
}

for (const handler of [handleCheckoutCompleted, handleCheckoutCompletedFulfillment]) {
  test(`${handler.name}: missing billing storage cannot acknowledge a paid checkout or credit a wallet`, async () => {
    const { stripe, db, writes } = fixtures({ ...subscription, status: 'active' });
    Object.assign(db, { rpc: async (name: string) => {
      assert.equal(name, 'billing_storage_available'); return { data: false, error: null };
    } });
    await assert.rejects(handler({ ...session, payment_status: 'paid' }, stripe, db), /BILLING_STORAGE_UNAVAILABLE/);
    assert.deepEqual(writes, []);
  });
}
for (const [name, handler] of [['public', handleCheckoutCompleted], ['forwarded', handleCheckoutCompletedFulfillment]] as const) {
  test(`${name} checkout preserves incomplete status without granting paid access or credit`, async () => {
    const { stripe, db, writes } = fixtures(); await handler(session, stripe, db);
    assert.equal(writes.find(w => 'status' in w)?.status, 'incomplete');
    assert.equal(writes.find(w => 'subscription_status' in w)?.plan, 'free');
  });
  test(`${name} delayed checkout cannot reactivate a canceled subscription`, async () => {
    const { stripe, db, writes } = fixtures({ ...subscription, status: 'canceled' });
    await handler({ ...session, payment_status: 'paid' }, stripe, db);
    assert.equal(writes.find(w => 'status' in w)?.status, 'canceled');
    assert.equal(writes.find(w => 'subscription_status' in w)?.plan, 'free');
  });
  test(`${name} subscription/customer/user/app conflicts are rejected before any write`, async () => {
    for (const changed of [{ ...subscription, customer: 'cus_b' }, { ...subscription, id: 'sub_b' },
      { ...subscription, metadata: { app: 'midas', user_id: 'user-b' } },
      { ...subscription, metadata: { app: 'other-app', user_id: 'user-a' } }]) {
      const { stripe, db, writes } = fixtures(changed);
      await assert.rejects(handler(session, stripe, db), /SUBSCRIPTION_OWNER_MISMATCH/);
      assert.deepEqual(writes, []);
    }
  });
}
