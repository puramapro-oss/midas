import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import type Stripe from 'stripe';

mock.module('@/lib/stripe/plans', { namedExports: {
  PLANS: { free: { limits: { dailyQuestions: 5 } }, pro: { limits: { dailyQuestions: 150 } } },
  getPlanByPriceId: (id: string) => id === 'price_known' ? { plan: 'pro', period: 'monthly' } : null,
} });
const { handleSubscriptionCreated, handleSubscriptionUpdated, handleSubscriptionDeleted } = await import('./handlers-subscription.ts');
const subscription = { id: 'sub_a', customer: 'cus_a', status: 'active', metadata: { app: 'midas', user_id: 'user-a' },
  items: { data: [{ price: { id: 'price_known' } }] } } as unknown as Stripe.Subscription;

function database(customer: string | null = 'cus_a', existing: Record<string, unknown> | null = null) {
  const writes: Array<{ table: string; data: Record<string, unknown> }> = [];
  const db = { from: (table: string) => {
    let operation = 'select'; let value: Record<string, unknown> = {};
    const query = {
      select: () => query, eq: () => query,
      maybeSingle: async () => ({ data: table === 'profiles' ? { id: 'user-a', stripe_customer_id: customer } : existing, error: null }),
      upsert: async (data: Record<string, unknown>) => { writes.push({ table, data }); return { error: null }; },
      update: (data: Record<string, unknown>) => { operation = 'update'; value = data; return query; },
      then: (resolve: (r: unknown) => void) => { if (operation === 'update') writes.push({ table, data: value }); resolve({ error: null }); },
    }; return query;
  } } as unknown as Parameters<typeof handleSubscriptionCreated>[1];
  return { db, writes };
}

test('all subscription transitions reject a customer belonging to another user before writing', async () => {
  for (const handler of [handleSubscriptionCreated, handleSubscriptionUpdated, handleSubscriptionDeleted]) {
    const { db, writes } = database('cus_b');
    await assert.rejects(handler(subscription, db), /SUBSCRIPTION_OWNER_MISMATCH/);
    assert.deepEqual(writes, []);
  }
});
test('an existing subscription cannot be reassigned through metadata', async () => {
  const { db, writes } = database('cus_a', { user_id: 'user-b', stripe_customer_id: 'cus_b', app_id: 'midas' });
  await assert.rejects(handleSubscriptionCreated(subscription, db), /SUBSCRIPTION_OWNER_MISMATCH/);
  assert.deepEqual(writes, []);
});
test('missing customer association and conflicting app attribution fail closed', async () => {
  for (const [db, input] of [[database(null).db, subscription], [database().db,
    { ...subscription, metadata: { ...subscription.metadata, app: 'another-app' } }]] as const) {
    await assert.rejects(handleSubscriptionCreated(input as Stripe.Subscription, db), /SUBSCRIPTION_OWNER_MISMATCH/);
  }
});
test('expanded Stripe customer objects use their ID without overwriting association', async () => {
  const { db, writes } = database();
  await handleSubscriptionCreated({ ...subscription, customer: { id: 'cus_a' } } as Stripe.Subscription, db);
  assert.equal(writes[0].data.stripe_customer_id, 'cus_a');
});
test('revocation also removes stale paid display benefits', async () => {
  const { db, writes } = database();
  await handleSubscriptionUpdated({ ...subscription, status: 'past_due' }, db);
  assert.equal(writes.find(w => w.table === 'subscriptions')?.data.status, 'past_due');
  const profile = writes.find(w => w.table === 'profiles')?.data;
  assert.equal(profile?.plan, 'free'); assert.equal(profile?.daily_questions_limit, 5);
});
