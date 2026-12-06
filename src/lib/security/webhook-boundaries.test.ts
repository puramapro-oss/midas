import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import Stripe from 'stripe';

// Real Stripe HMAC verification, entirely local; no SDK API method is called.
const webhookSecret = 'whsec_SYNTHETIC_T2_ONLY';
const internalSecret = 'SYNTHETIC_T2_INTERNAL_ONLY';
process.env.STRIPE_WEBHOOK_SECRET = webhookSecret;
process.env.INTERNAL_WEBHOOK_SECRET = internalSecret;
const stripe = new Stripe('sk_test_SYNTHETIC_T2_ONLY');
let businessCalls = 0;
const forbiddenHandler = () => { businessCalls++; throw new Error('unexpected business action'); };
mock.module('@/lib/stripe/helpers', { namedExports: { getStripe: () => stripe, getAdminSupabase: () => ({}) } });
const supportedEvents = new Set(['checkout.session.completed', 'invoice.paid', 'invoice.payment_failed',
  'customer.subscription.created', 'customer.subscription.updated', 'customer.subscription.deleted',
  'charge.refunded', 'account.updated', 'transfer.created', 'transfer.reversed', 'payout.paid', 'payout.failed']);
mock.module('@/lib/stripe/webhook-ledger', { namedExports: {
  isSupportedStripeEvent: (type: string) => supportedEvents.has(type),
  withStripeWebhookClaim: async (_event: unknown, _body: string, _client: unknown, handler: () => Promise<void>) => {
    await handler(); return 'processed' as const;
  },
} });
for (const [path, names] of [
  ['../../app/api/stripe/webhook/handlers-payment.ts', ['handleCheckoutCompleted', 'handleInvoicePaid', 'handleInvoicePaymentFailed', 'handleChargeRefunded']],
  ['../../app/api/stripe/webhook/handlers-subscription.ts', ['handleSubscriptionEvent', 'handleSubscriptionCreated', 'handleSubscriptionUpdated', 'handleSubscriptionDeleted']],
  ['../../app/api/stripe/webhook/handlers-connect.ts', ['handleAccountUpdated', 'handleTransferCreated', 'handleTransferReversed', 'handlePayoutEvent']],
  ['../../app/api/internal/stripe-fulfillment/handlers-fulfillment.ts', ['handleCheckoutCompletedFulfillment']],
] as const) {
  mock.module(new URL(path, import.meta.url).href, { namedExports: Object.fromEntries(names.map((name) => [name, forbiddenHandler])) });
}
const publicWebhook = await import('../../app/api/stripe/webhook/route.ts');
const internalWebhook = await import('../../app/api/internal/stripe-fulfillment/route.ts');
const payload = JSON.stringify({ id: 'evt_synthetic', type: 'synthetic.no_action', data: { object: {} } });
function request(internal: boolean, body = payload, headers: Record<string, string> = {}) {
  return new Request(`https://midas.test/api/${internal ? 'internal/stripe-fulfillment' : 'stripe/webhook'}`, { method: 'POST', body, headers });
}
test('public webhook rejects missing, forged and body-mismatched signatures before any handler', async () => {
  assert.equal((await publicWebhook.POST(request(false))).status, 400);
  assert.equal((await publicWebhook.POST(request(false, payload, { 'stripe-signature': 'synthetic-forged' }))).status, 400);
  const signature = stripe.webhooks.generateTestHeaderString({ payload, secret: webhookSecret });
  assert.equal((await publicWebhook.POST(request(false, payload + ' ', { 'stripe-signature': signature }))).status, 400);
  assert.equal(businessCalls, 0);
});
test('internal webhook requires both its bearer secret and a valid payload signature', async () => {
  const signature = stripe.webhooks.generateTestHeaderString({ payload, secret: webhookSecret });
  assert.equal((await internalWebhook.POST(request(true, payload, { 'x-stripe-signature': signature }))).status, 401);
  assert.equal((await internalWebhook.POST(request(true, payload, { 'x-internal-secret': 'synthetic-wrong', 'x-stripe-signature': signature }))).status, 401);
  assert.equal((await internalWebhook.POST(request(true, payload, { 'x-internal-secret': internalSecret }))).status, 400);
  assert.equal((await internalWebhook.POST(request(true, payload, { 'x-internal-secret': internalSecret, 'x-stripe-signature': 'synthetic-forged' }))).status, 400);
  assert.equal(businessCalls, 0);
});
test('correct synthetic signatures reach only the unknown-event acknowledgement', async () => {
  const signature = stripe.webhooks.generateTestHeaderString({ payload, secret: webhookSecret });
  const publicResponse = await publicWebhook.POST(request(false, payload, { 'stripe-signature': signature }));
  const internalResponse = await internalWebhook.POST(request(true, payload, { 'x-internal-secret': internalSecret, 'x-stripe-signature': signature }));
  assert.equal(publicResponse.status, 200); assert.equal(internalResponse.status, 200);
  assert.deepEqual(await publicResponse.json(), { received: true });
  assert.deepEqual(await internalResponse.json(), { received: true });
  assert.equal(businessCalls, 0);
});
test('missing server configuration fails closed without leaking configured synthetic secrets', async () => {
  delete process.env.INTERNAL_WEBHOOK_SECRET;
  delete process.env.STRIPE_WEBHOOK_SECRET;
  try {
    const responses = [await internalWebhook.POST(request(true)), await publicWebhook.POST(request(false, payload, { 'stripe-signature': 'synthetic-forged' }))];
    assert.equal(responses[0].status, 401); assert.equal(responses[1].status, 500);
    for (const response of responses) assert.doesNotMatch(await response.text(), /SYNTHETIC_T2/);
    assert.equal(businessCalls, 0);
  } finally {
    process.env.INTERNAL_WEBHOOK_SECRET = internalSecret;
    process.env.STRIPE_WEBHOOK_SECRET = webhookSecret;
  }
});

test('signed events for another app or without attribution never reach MIDAS handlers', async () => {
  for (const metadata of [{ app: 'other' }, {}, { app: 'midas', app_slug: 'other' }]) {
    const body = JSON.stringify({ id: 'evt_synthetic_other', type: 'customer.subscription.created', data: { object: { metadata } } });
    const signature = stripe.webhooks.generateTestHeaderString({ payload: body, secret: webhookSecret });
    for (const response of [await publicWebhook.POST(request(false, body, { 'stripe-signature': signature })),
      await internalWebhook.POST(request(true, body, { 'x-internal-secret': internalSecret, 'x-stripe-signature': signature }))]) {
      assert.equal(response.status, 200);
    }
  }
  assert.equal(businessCalls, 0);
});

test('signed events with failing business handlers fail closed with 500 and no exception disclosure', async () => {
  const failingPayload = JSON.stringify({ id: 'evt_synthetic_failure', type: 'invoice.paid',
    data: { object: { metadata: { app: 'midas' } } } });
  const signature = stripe.webhooks.generateTestHeaderString({ payload: failingPayload, secret: webhookSecret });
  const logs: unknown[][] = [];
  const logger = mock.method(console, 'error', (...args: unknown[]) => { logs.push(args); });
  try {
    for (const response of [await publicWebhook.POST(request(false, failingPayload, { 'stripe-signature': signature })),
      await internalWebhook.POST(request(true, failingPayload, { 'x-internal-secret': internalSecret, 'x-stripe-signature': signature }))]) {
      assert.equal(response.status, 500); assert.deepEqual(await response.json(), { error: 'Erreur interne' });
    }
    assert.equal(businessCalls, 2); assert.deepEqual(logs, []);
  } finally { logger.mock.restore(); }
});
