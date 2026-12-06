import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import type Stripe from 'stripe';

mock.module('@/lib/stripe/plans', { namedExports: {
  PLANS: { free: { limits: { dailyQuestions: 3 } }, pro: { limits: { dailyQuestions: 50 } } },
  getPlanByPriceId: (id: string) => id === 'price_known' ? { plan: 'pro', period: 'monthly' } : null,
} });
const { handleSubscriptionCreated, handleSubscriptionUpdated, handleSubscriptionDeleted } = await import('./handlers-subscription.ts');
const subscription = { id: 'sub_test', customer: 'cus_test', status: 'active', metadata: { app: 'midas', user_id: 'user-a' },
  items: { data: [{ price: { id: 'price_known' } }] } } as unknown as Stripe.Subscription;

function database(fail = false) {
  const writes: Array<{ table: string; data: Record<string, unknown> }> = [];
  const db = { from: (table: string) => ({
    select: () => ({ eq: () => ({ maybeSingle: async () => ({
      data: table === 'profiles' ? { id: 'user-a', stripe_customer_id: 'cus_test' } : null,
      error: fail ? { code: 'DATABASE_ERROR' } : null,
    }) }) }),
    upsert: async (data: Record<string, unknown>) => {
      writes.push({ table, data });
      return { error: fail || (table === 'subscriptions' && 'billing_period' in data) ? { code: 'SCHEMA_ERROR' } : null };
    },
    update: (data: Record<string, unknown>) => ({ eq: async () => {
      writes.push({ table, data }); return { error: fail ? { code: 'DATABASE_ERROR' } : null };
    } }),
  }) } as unknown as Parameters<typeof handleSubscriptionCreated>[1];
  return { db, writes };
}

test('creates an app-scoped subscription using columns present in production', async () => {
  const { db, writes } = database(); await handleSubscriptionCreated(subscription, db);
  const row = writes.find(x => x.table === 'subscriptions')!.data;
  assert.equal(row.app_id, 'midas'); assert.equal('billing_period' in row, false);
});

test('suspension synchronizes the entitlement row even with an unknown price', async () => {
  const { db, writes } = database();
  await handleSubscriptionUpdated({ ...subscription, status: 'past_due', items: { data: [] } } as unknown as Stripe.Subscription, db);
  assert.equal(writes.find(x => x.table === 'subscriptions')?.data.status, 'past_due');
  assert.equal(writes.find(x => x.table === 'subscriptions')?.data.plan, 'free');
});

test('database failures propagate so Stripe can retry instead of losing the update', async () => {
  for (const handler of [handleSubscriptionCreated, handleSubscriptionUpdated, handleSubscriptionDeleted]) {
    await assert.rejects(handler(subscription, database(true).db), /SUBSCRIPTION_PERSISTENCE_FAILED/);
  }
});

test('deletion revokes the entitlement before a subsequent profile failure', async () => {
  let status: unknown;
  const db = { from: (table: string) => ({
    select: () => ({ eq: () => ({ maybeSingle: async () => ({
      data: table === 'profiles' ? { id: 'user-a', stripe_customer_id: 'cus_test' } : null, error: null,
    }) }) }),
    upsert: async (data: Record<string, unknown>) => { status = data.status; return { error: null }; },
    update: () => ({ eq: async () => ({ error: { code: 'PROFILE_FAILURE' } }) }),
  }) } as unknown as Parameters<typeof handleSubscriptionDeleted>[1];
  await assert.rejects(handleSubscriptionDeleted(subscription, db), /SUBSCRIPTION_PERSISTENCE_FAILED/);
  assert.equal(status, 'canceled');
});
