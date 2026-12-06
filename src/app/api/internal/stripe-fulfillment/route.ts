import { NextResponse } from 'next/server';
import Stripe from 'stripe';
import { getStripe, getAdminSupabase } from '@/lib/stripe/helpers';
import { isMidasStripeObject } from '@/lib/stripe/event-scope';
import { isSupportedStripeEvent, withStripeWebhookClaim } from '@/lib/stripe/webhook-ledger';
import {
  handleCheckoutCompleted,
  handleInvoicePaid,
  handleInvoicePaymentFailed,
  handleChargeRefunded,
} from '../../stripe/webhook/handlers-payment';
import {
  handleSubscriptionEvent,
} from '../../stripe/webhook/handlers-subscription';
import {
  handleAccountUpdated,
  handleTransferCreated,
  handleTransferReversed,
  handlePayoutEvent,
} from '../../stripe/webhook/handlers-connect';

export async function POST(request: Request) {
  try {
    const internalSecret = request.headers.get('x-internal-secret');
    if (internalSecret !== process.env.INTERNAL_WEBHOOK_SECRET) {
      return NextResponse.json({ error: 'Non autorisé' }, { status: 401 });
    }

    const rawBody = await request.text();
    const signature = request.headers.get('x-stripe-signature');

    if (!signature) {
      return NextResponse.json({ error: 'Signature manquante' }, { status: 400 });
    }

    const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
    if (!webhookSecret) {
      return NextResponse.json({ error: 'Webhook secret non configure' }, { status: 500 });
    }

    const stripe = getStripe();
    let event: Stripe.Event;

    try {
      event = stripe.webhooks.constructEvent(rawBody, signature, webhookSecret);
    } catch {
      return NextResponse.json({ error: 'Signature invalide' }, { status: 400 });
    }

    if (!isMidasStripeObject(event.data.object)) return NextResponse.json({ received: true });
    if (!isSupportedStripeEvent(event.type)) return NextResponse.json({ received: true });
    const adminSupabase = getAdminSupabase();
    const outcome = await withStripeWebhookClaim(event, rawBody, adminSupabase, async () => {
      switch (event.type) {
      case 'checkout.session.completed': {
        const session = event.data.object as Stripe.Checkout.Session;
        await handleCheckoutCompleted(session, stripe, adminSupabase);
        break;
      }

      case 'invoice.paid': {
        const invoice = event.data.object as Stripe.Invoice;
        await handleInvoicePaid(invoice, stripe, adminSupabase);
        break;
      }

      case 'invoice.payment_failed': {
        const invoice = event.data.object as Stripe.Invoice;
        await handleInvoicePaymentFailed(invoice, stripe, adminSupabase);
        break;
      }

      case 'customer.subscription.created':
      case 'customer.subscription.updated':
      case 'customer.subscription.deleted': {
        const subscription = event.data.object as Stripe.Subscription;
        await handleSubscriptionEvent(subscription, stripe, adminSupabase);
        break;
      }

      case 'charge.refunded': {
        const charge = event.data.object as Stripe.Charge;
        await handleChargeRefunded(charge, adminSupabase);
        break;
      }

      case 'account.updated': {
        const account = event.data.object as Stripe.Account;
        await handleAccountUpdated(account, adminSupabase);
        break;
      }

      case 'transfer.created': {
        const transfer = event.data.object as Stripe.Transfer;
        await handleTransferCreated(transfer, adminSupabase);
        break;
      }

      case 'transfer.reversed': {
        const transfer = event.data.object as Stripe.Transfer;
        await handleTransferReversed(transfer, adminSupabase);
        break;
      }

      case 'payout.paid':
      case 'payout.failed': {
        await handlePayoutEvent(event, adminSupabase);
        break;
      }
      }
    });

    return NextResponse.json({ received: true, ...(outcome === 'duplicate' ? { duplicate: true } : {}) });
  } catch {
    return NextResponse.json({ error: 'Erreur interne' }, { status: 500 });
  }
}
