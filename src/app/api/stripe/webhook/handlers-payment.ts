import Stripe from 'stripe';
import { PLANS, getPlanByPriceId } from '@/lib/stripe/plans';
import { dispatchCommissionsFromStripeInvoice } from '@/lib/commission-engine';
import { dispatchKarmaSplit } from '@/lib/karma/dispatch';
import { PRIME_TRANCHE_1, PRIME_TRANCHE_2, PRIME_TRANCHE_3 } from '@/lib/constants/prime';
import type { SupabaseClient } from '@supabase/supabase-js';
import { assertCheckoutSubscription, isPaidActiveCheckout } from '@/lib/stripe/checkout-contract';
import { assertSubscriptionOwner, stripeObjectId } from '@/lib/stripe/subscription-owner';
import { handleSubscriptionUpdated } from './handlers-subscription';
import { assertBillingStorageAvailable } from '@/lib/stripe/billing-storage';
import { assertPersistenceResult } from '@/lib/stripe/persistence-result';

// Legacy tables are untyped; the factory pins the runtime schema to MIDAS.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AdminSupabase = SupabaseClient<any, any, any>;

export async function handleCheckoutCompleted(
  session: Stripe.Checkout.Session,
  stripe: Stripe,
  adminSupabase: AdminSupabase
) {
  const userId = session.metadata?.user_id;
  if (!userId) return;

  if (session.subscription) {
    const subscription = await stripe.subscriptions.retrieve(stripeObjectId(session.subscription)!);
    assertCheckoutSubscription(session, subscription);
    await assertSubscriptionOwner(subscription, adminSupabase);
    if (!isPaidActiveCheckout(session, subscription)) {
      await handleSubscriptionUpdated(subscription, adminSupabase);
      return;
    }
    await assertBillingStorageAvailable(adminSupabase);
    const priceId = subscription.items.data[0]?.price?.id;

    if (priceId) {
      const planInfo = getPlanByPriceId(priceId);

      if (planInfo) {
        const now = new Date();
        const profileResult = await adminSupabase
          .from('profiles')
          .update({
            plan: planInfo.plan,
            billing_period: planInfo.period,
            stripe_customer_id: stripeObjectId(session.customer),
            stripe_subscription_id: subscription.id,
            subscription_status: 'active',
            subscription_started_at: now.toISOString(),
            daily_questions_limit: PLANS[planInfo.plan].limits.dailyQuestions,
            updated_at: now.toISOString(),
          })
          .eq('id', userId);
        assertPersistenceResult(profileResult);

        const subscriptionResult = await adminSupabase.from('subscriptions').upsert({
          user_id: userId,
          app_id: 'midas',
          stripe_subscription_id: subscription.id,
          stripe_customer_id: stripeObjectId(session.customer),
          status: 'active',
          plan: planInfo.plan,
          started_at: now.toISOString(),
        }, { onConflict: 'stripe_subscription_id' });
        assertPersistenceResult(subscriptionResult);

        const t1 = PRIME_TRANCHE_1;
        const m1 = new Date(now); m1.setMonth(m1.getMonth() + 1);
        const m2 = new Date(now); m2.setMonth(m2.getMonth() + 2);

        // Idempotence Stripe : un retry webhook du même checkout ne doit JAMAIS
        // re-créditer la prime ni dupliquer les tranches.
        const existingTrancheResult = await adminSupabase
          .from('prime_tranches')
          .select('id')
          .eq('user_id', userId)
          .eq('app_id', 'midas')
          .eq('palier', 1)
          .maybeSingle();
        assertPersistenceResult(existingTrancheResult);
        const existingTranche = existingTrancheResult.data;

        if (!existingTranche) {
          const trancheResult = await adminSupabase.from('prime_tranches').insert([
            { user_id: userId, app_id: 'midas', palier: 1, amount: t1, scheduled_for: now.toISOString(), credited_at: now.toISOString(), status: 'credited' },
            { user_id: userId, app_id: 'midas', palier: 2, amount: PRIME_TRANCHE_2, scheduled_for: m1.toISOString(), status: 'scheduled' },
            { user_id: userId, app_id: 'midas', palier: 3, amount: PRIME_TRANCHE_3, scheduled_for: m2.toISOString(), status: 'scheduled' },
          ]);
          assertPersistenceResult(trancheResult);

          const walletResult = await adminSupabase.rpc('increment_wallet_balance', { uid: userId, delta: t1 });
          assertPersistenceResult(walletResult);
        }
      }
    }
  }

  if (session.amount_total) {
    await assertBillingStorageAvailable(adminSupabase);
    // Idempotence : clé payment_intent (fallback session.id) — un payment
    // déjà enregistré n'est pas réinséré.
    const paymentKey = String(session.payment_intent ?? session.id);
    const existingPaymentResult = await adminSupabase
      .from('payments')
      .select('id')
      .eq('stripe_payment_id', paymentKey)
      .maybeSingle();
    assertPersistenceResult(existingPaymentResult);
    const existingPayment = existingPaymentResult.data;

    if (!existingPayment) {
      const paymentResult = await adminSupabase.from('payments').insert({
        user_id: userId,
        stripe_payment_id: paymentKey,
        amount: session.amount_total,
        amount_after_discount: session.amount_total - (session.total_details?.amount_discount ?? 0),
        discount_applied: session.total_details?.amount_discount ?? 0,
        currency: session.currency ?? 'eur',
        status: 'completed',
        plan: session.metadata?.plan ?? 'pro',
        billing_period: session.metadata?.period ?? 'monthly',
      });
      assertPersistenceResult(paymentResult);
    }
  }
}

export async function handleInvoicePaid(
  invoice: Stripe.Invoice,
  stripe: Stripe,
  adminSupabase: AdminSupabase
) {
  const subscriptionId = String((invoice as unknown as Record<string, unknown>).subscription ?? '');

  if (subscriptionId) {
    const subscription = await stripe.subscriptions.retrieve(subscriptionId);
    const userId = subscription.metadata?.user_id;

    if (userId) {
      const profileResult = await adminSupabase
        .from('profiles')
        .update({
          subscription_status: 'active',
          updated_at: new Date().toISOString(),
        })
        .eq('id', userId);
      assertPersistenceResult(profileResult);

      const invoiceWithMeta = invoice as Stripe.Invoice & {
        subscription_details?: { metadata?: Record<string, string> | null };
      };
      invoiceWithMeta.subscription_details = {
        metadata: { user_id: userId },
      };
    }
  }

  await dispatchCommissionsFromStripeInvoice(invoice, adminSupabase);
  await dispatchKarmaSplit(invoice, adminSupabase);
}

export async function handleInvoicePaymentFailed(
  invoice: Stripe.Invoice,
  stripe: Stripe,
  adminSupabase: AdminSupabase
) {
  const subscriptionId = String((invoice as unknown as Record<string, unknown>).subscription ?? '');

  if (subscriptionId) {
    const subscription = await stripe.subscriptions.retrieve(subscriptionId);
    const userId = subscription.metadata?.user_id;

    if (userId) {
      const profileResult = await adminSupabase
        .from('profiles')
        .update({
          subscription_status: 'past_due',
          updated_at: new Date().toISOString(),
        })
        .eq('id', userId);
      assertPersistenceResult(profileResult);
    }
  }
}

export async function handleChargeRefunded(
  charge: Stripe.Charge,
  adminSupabase: AdminSupabase
) {
  const userId = (charge.metadata?.user_id) ?? null;
  if (!userId) return;

  const profileResult = await adminSupabase
    .from('profiles')
    .select('subscription_started_at')
    .eq('id', userId)
    .maybeSingle();
  assertPersistenceResult(profileResult);
  const profile = profileResult.data as { subscription_started_at?: string | null } | null;

  const startedAt = profile?.subscription_started_at
    ? new Date(profile.subscription_started_at).getTime()
    : null;
  const within30j = startedAt && (Date.now() - startedAt) < 30 * 24 * 60 * 60 * 1000;

  const tranchesResult = await adminSupabase
    .from('prime_tranches')
    .select('amount')
    .eq('user_id', userId)
    .eq('status', 'credited');
  assertPersistenceResult(tranchesResult);
  const tranches = tranchesResult.data as Array<{ amount?: number | string | null }> | null;
  const primeCredited = (tranches ?? []).reduce((s, t) => s + Number(t.amount ?? 0), 0);

  const retractionResult = await adminSupabase.from('retractions').insert({
    user_id: userId,
    app_id: 'midas',
    amount_refunded: (charge.amount_refunded ?? 0) / 100,
    prime_deducted: within30j ? primeCredited : 0,
    processed: true,
    processed_at: new Date().toISOString(),
    notes: within30j ? 'Annulation <30j — prime déduite (Art. L221-28 3°)' : 'Remboursement hors fenêtre prime',
  });
  assertPersistenceResult(retractionResult);
}
