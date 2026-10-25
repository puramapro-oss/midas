import type Stripe from 'stripe';
import type { getAdminSupabase } from './helpers';

type Profile = { id: string; email?: string | null; stripe_customer_id: string | null };

/** Bind the legacy public profile and MIDAS fulfillment profile before creating a payment session. */
export async function ensureCheckoutCustomer(
  user: { id: string; email?: string }, profile: Profile,
  admin: ReturnType<typeof getAdminSupabase>, stripe: Stripe,
): Promise<string> {
  if (profile.id !== user.id) throw new Error('CUSTOMER_OWNER_MISMATCH');
  const billing = await admin.from('profiles').select('id,stripe_customer_id').eq('id', user.id).maybeSingle();
  if (billing.error || billing.data?.id !== user.id) throw new Error('BILLING_PROFILE_UNAVAILABLE');
  const ids: Record<'public' | 'midas', string | null> = {
    public: profile.stripe_customer_id, midas: billing.data.stripe_customer_id,
  };
  if (Object.values(ids).some(id => id !== null && (typeof id !== 'string' || !/^cus_[A-Za-z0-9]+$/.test(id))) ||
      (ids.public && ids.midas && ids.public !== ids.midas)) throw new Error('CUSTOMER_ASSOCIATION_CONFLICT');
  const customerId = ids.public ?? ids.midas ?? (await stripe.customers.create({
    email: profile.email ?? user.email ?? '', metadata: { user_id: user.id, app: 'midas' },
  }, { idempotencyKey: `midas-customer-${user.id}` })).id;
  if (!/^cus_[A-Za-z0-9]+$/.test(customerId)) throw new Error('CUSTOMER_ASSOCIATION_INVALID');

  for (const schema of ['public', 'midas'] as const) {
    if (ids[schema] === customerId) continue;
    // No user can edit billing columns. Never replace a concurrent association.
    const saved = await admin.schema(schema).from('profiles').update({ stripe_customer_id: customerId })
      .eq('id', user.id).is('stripe_customer_id', null).select('id,stripe_customer_id').maybeSingle();
    if (saved.error || saved.data?.id !== user.id || saved.data.stripe_customer_id !== customerId) {
      throw new Error('CUSTOMER_ASSOCIATION_UNCONFIRMED');
    }
  }
  // An interrupted association creates no Checkout session. A retry reuses the
  // same existing customer/idempotency key and fills only the missing binding.
  return customerId;
}
