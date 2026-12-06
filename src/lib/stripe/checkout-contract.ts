import type Stripe from 'stripe';
import { isMidasStripeObject } from './event-scope';
import { stripeObjectId } from './subscription-owner';

/** Checkout completion is neither proof of payment nor authority over another subscriber. */
export function assertCheckoutSubscription(session: Stripe.Checkout.Session, subscription: Stripe.Subscription): void {
  if (!isMidasStripeObject(session) || !isMidasStripeObject(subscription) ||
      !session.metadata?.user_id || session.metadata.user_id !== subscription.metadata?.user_id ||
      !stripeObjectId(session.customer) || stripeObjectId(session.customer) !== stripeObjectId(subscription.customer) ||
      stripeObjectId(session.subscription) !== subscription.id) throw new Error('SUBSCRIPTION_OWNER_MISMATCH');
}

export function isPaidActiveCheckout(session: Stripe.Checkout.Session, subscription: Stripe.Subscription): boolean {
  return session.status === 'complete' && session.payment_status === 'paid' && subscription.status === 'active';
}
