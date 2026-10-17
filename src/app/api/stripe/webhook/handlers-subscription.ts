import Stripe from 'stripe';
import { PLANS, getPlanByPriceId } from '@/lib/stripe/plans';
import type { SupabaseClient } from '@supabase/supabase-js';
import { assertSubscriptionOwner, stripeObjectId } from '@/lib/stripe/subscription-owner';

// Legacy tables are untyped; the factory pins the runtime schema to MIDAS.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AdminSupabase = SupabaseClient<any, any, any>;

/** Stripe does not guarantee event order. Never grant rights from an old snapshot. */
export async function handleSubscriptionEvent(subscription: Stripe.Subscription, stripe: Stripe, adminSupabase: AdminSupabase) {
  await assertSubscriptionOwner(subscription, adminSupabase);
  const current = await stripe.subscriptions.retrieve(subscription.id);
  if (current.id !== subscription.id || current.metadata?.user_id !== subscription.metadata?.user_id ||
      stripeObjectId(current.customer) !== stripeObjectId(subscription.customer)) {
    throw new Error('SUBSCRIPTION_OWNER_MISMATCH');
  }
  // A provider error propagates to the receiver (500/retry); the old event is not a fallback.
  if (current.status === 'canceled') await handleSubscriptionDeleted(current, adminSupabase);
  else await handleSubscriptionUpdated(current, adminSupabase);
}

export async function handleSubscriptionCreated(
  subscription: Stripe.Subscription,
  adminSupabase: AdminSupabase
) {
  const { userId, customerId } = await assertSubscriptionOwner(subscription, adminSupabase);

  const priceId = subscription.items.data[0]?.price?.id;
  const planInfo = priceId ? getPlanByPriceId(priceId) : null;

  const { error } = await adminSupabase.from('subscriptions').upsert(
    {
      user_id: userId,
      app_id: 'midas',
      stripe_subscription_id: subscription.id,
      stripe_customer_id: customerId,
      status: subscription.status,
      plan: planInfo?.plan ?? 'free',
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'stripe_subscription_id' }
  );
  if (error) throw new Error('SUBSCRIPTION_PERSISTENCE_FAILED');
}

export async function handleSubscriptionUpdated(
  subscription: Stripe.Subscription,
  adminSupabase: AdminSupabase
) {
  const userId = subscription.metadata?.user_id;
  if (!userId) return;

  const priceId = subscription.items.data[0]?.price?.id;
  const planInfo = priceId ? getPlanByPriceId(priceId) : null;
  const isActive = subscription.status === 'active' || subscription.status === 'trialing';

  const updateData: Record<string, unknown> = {
    stripe_subscription_id: subscription.id,
    stripe_customer_id: stripeObjectId(subscription.customer),
    subscription_status: subscription.status,
    updated_at: new Date().toISOString(),
  };

  if (planInfo && isActive) {
    updateData.plan = planInfo.plan;
    updateData.billing_period = planInfo.period;
    updateData.daily_questions_limit = PLANS[planInfo.plan].limits.dailyQuestions;
  } else {
    updateData.plan = 'free';
    updateData.billing_period = null;
    updateData.daily_questions_limit = PLANS.free.limits.dailyQuestions;
  }

  // Admission reads this durable row, not the display fields on profiles.
  // Persist revocation even if the product price is unknown or has disappeared.
  await handleSubscriptionCreated(subscription, adminSupabase);
  const { error } = await adminSupabase
    .from('profiles')
    .update(updateData)
    .eq('id', userId);
  if (error) throw new Error('SUBSCRIPTION_PERSISTENCE_FAILED');
}

export async function handleSubscriptionDeleted(
  subscription: Stripe.Subscription,
  adminSupabase: AdminSupabase
) {
  const userId = subscription.metadata?.user_id;
  if (!userId) return;

  // Revoke the entitlement before updating optional display/legacy benefits.
  await handleSubscriptionCreated({ ...subscription, status: 'canceled' }, adminSupabase);
  const { error } = await adminSupabase
    .from('profiles')
    .update({
      plan: 'free',
      billing_period: null,
      subscription_status: 'canceled',
      stripe_subscription_id: null,
      daily_questions_limit: PLANS.free.limits.dailyQuestions,
      updated_at: new Date().toISOString(),
    })
    .eq('id', userId);
  if (error) throw new Error('SUBSCRIPTION_PERSISTENCE_FAILED');

  const { error: trancheError } = await adminSupabase
    .from('prime_tranches')
    .update({ status: 'cancelled', cancelled_at: new Date().toISOString() })
    .eq('user_id', userId)
    .eq('app_id', 'midas')
    .eq('status', 'scheduled');
  if (trancheError) throw new Error('SUBSCRIPTION_PERSISTENCE_FAILED');
}
