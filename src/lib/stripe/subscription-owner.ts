import type Stripe from 'stripe';
import type { SupabaseClient } from '@supabase/supabase-js';
import { isMidasStripeObject } from './event-scope';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AdminSupabase = SupabaseClient<any, any, any>;

export function stripeObjectId(value: unknown): string | undefined {
  if (typeof value === 'string' && value) return value;
  if (value && typeof value === 'object' && 'id' in value && typeof value.id === 'string' && value.id) return value.id;
  return undefined;
}

/** Signed metadata alone must not reassign another customer's subscription. */
export async function assertSubscriptionOwner(subscription: Stripe.Subscription, db: AdminSupabase) {
  const userId = subscription.metadata?.user_id;
  const customerId = stripeObjectId(subscription.customer);
  if (!userId || !customerId || !isMidasStripeObject(subscription)) throw new Error('SUBSCRIPTION_OWNER_MISMATCH');
  const profile = await db.from('profiles').select('id,stripe_customer_id').eq('id', userId).maybeSingle();
  const existing = await db.from('subscriptions').select('user_id,stripe_customer_id,app_id')
    .eq('stripe_subscription_id', subscription.id).maybeSingle();
  if (profile.error || existing.error) throw new Error('SUBSCRIPTION_PERSISTENCE_FAILED');
  if (profile.data?.id !== userId || profile.data.stripe_customer_id !== customerId ||
      (existing.data && (existing.data.user_id !== userId || existing.data.stripe_customer_id !== customerId ||
        existing.data.app_id !== 'midas'))) throw new Error('SUBSCRIPTION_OWNER_MISMATCH');
  return { userId, customerId };
}
