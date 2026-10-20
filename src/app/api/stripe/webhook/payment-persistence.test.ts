import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import type Stripe from 'stripe';

mock.module('@/lib/stripe/plans', { namedExports: {
  PLANS: { free: { limits: { dailyQuestions: 5 } }, pro: { limits: { dailyQuestions: 150 } } },
  getPlanByPriceId: () => ({ plan: 'pro', period: 'monthly' }),
} });
mock.module('@/lib/commission-engine', { namedExports: { dispatchCommissionsFromStripeInvoice: async () => undefined } });
mock.module('@/lib/karma/dispatch', { namedExports: { dispatchKarmaSplit: async () => undefined } });

const { handleInvoicePaymentFailed } = await import('./handlers-payment.ts');
const { withStripeWebhookClaim } = await import('@/lib/stripe/webhook-ledger');

const event = {
  id: 'evt_payment_failed',
  type: 'invoice.payment_failed',
  data: { object: { id: 'in_failed', subscription: 'sub_fixture' } },
} as unknown as Stripe.Event;

function fixture(mutationResult: unknown) {
  const rpcCalls: string[] = [];
  const client = {
    async rpc(name: string) {
      rpcCalls.push(name);
      if (name === 'claim_stripe_webhook_event') return { data: 'claimed', error: null };
      return { data: true, error: null };
    },
    from(table: string) {
      assert.equal(table, 'profiles');
      const query = {
        update: () => query,
        eq: () => query,
        then: (resolve: (value: unknown) => void) => resolve(mutationResult),
      };
      return query;
    },
  };
  const stripe = { subscriptions: { retrieve: async () => ({ metadata: { user_id: 'user-a' } }) } } as unknown as Stripe;
  return { client, rpcCalls, stripe };
}

for (const [label, mutationResult] of [
  ['resolved SQL error', { data: null, error: { code: '42501' } }],
  ['missing SQL result', undefined],
] as const) {
  test(`invoice.payment_failed quarantines a ${label} and never completes`, async () => {
    const { client, rpcCalls, stripe } = fixture(mutationResult);
    await assert.rejects(
      withStripeWebhookClaim(event, '{}', client, () =>
        handleInvoicePaymentFailed(event.data.object as Stripe.Invoice, stripe, client as never)),
      /STRIPE_PERSISTENCE_FAILED/,
    );
    assert.deepEqual(rpcCalls, ['claim_stripe_webhook_event', 'quarantine_stripe_webhook_event']);
  });
}

test('invoice.payment_failed completes only after a confirmed mutation', async () => {
  const { client, rpcCalls, stripe } = fixture({ data: null, error: null });
  assert.equal(
    await withStripeWebhookClaim(event, '{}', client, () =>
      handleInvoicePaymentFailed(event.data.object as Stripe.Invoice, stripe, client as never)),
    'processed',
  );
  assert.deepEqual(rpcCalls, ['claim_stripe_webhook_event', 'complete_stripe_webhook_event']);
});
