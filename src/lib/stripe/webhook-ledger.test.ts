import assert from 'node:assert/strict';
import { test } from 'node:test';
import type Stripe from 'stripe';
import { StripeWebhookClaimError, withStripeWebhookClaim } from './webhook-ledger';

const event = {
  id: 'evt_fixture',
  type: 'invoice.paid',
  data: { object: { id: 'in_fixture' } },
} as Stripe.Event;

function clientWith(...results: Array<{ data: unknown; error: unknown }>) {
  const calls: Array<[string, Record<string, unknown>]> = [];
  return {
    calls,
    async rpc(name: string, args: Record<string, unknown>) {
      calls.push([name, args]);
      return results.shift() ?? { data: null, error: new Error('missing fixture') };
    },
  };
}

test('webhook ledger claims, runs and terminally completes one event', async () => {
  const client = clientWith({ data: 'claimed', error: null }, { data: true, error: null });
  let handlerCalls = 0;
  assert.equal(await withStripeWebhookClaim(event, '{"fixture":1}', client, async () => { handlerCalls++; }), 'processed');
  assert.equal(handlerCalls, 1);
  assert.deepEqual(client.calls.map(([name]) => name), ['claim_stripe_webhook_event', 'complete_stripe_webhook_event']);
  assert.deepEqual({ ...client.calls[0]?.[1], p_payload_sha256: undefined, p_claim_token: undefined }, {
    p_event_id: 'evt_fixture', p_event_type: 'invoice.paid', p_object_id: 'in_fixture',
    p_payload_sha256: undefined, p_claim_token: undefined,
  });
  assert.match(String(client.calls[0]?.[1].p_payload_sha256), /^[0-9a-f]{64}$/);
});

test('webhook ledger acknowledges a completed duplicate without running the handler', async () => {
  const client = clientWith({ data: 'completed', error: null });
  let handlerCalls = 0;
  assert.equal(await withStripeWebhookClaim(event, '{}', client, async () => { handlerCalls++; }), 'duplicate');
  assert.equal(handlerCalls, 0);
});

for (const state of ['processing', 'manual_review', 'conflict'] as const) {
  test(`webhook ledger fails closed for state ${state}`, async () => {
    const client = clientWith({ data: state, error: null });
    let handlerCalls = 0;
    await assert.rejects(withStripeWebhookClaim(event, '{}', client, async () => { handlerCalls++; }),
      (error: unknown) => error instanceof StripeWebhookClaimError && error.state === state);
    assert.equal(handlerCalls, 0);
  });
}

test('webhook ledger quarantines a failed handler and never marks it completed', async () => {
  const client = clientWith({ data: 'claimed', error: null }, { data: true, error: null });
  await assert.rejects(withStripeWebhookClaim(event, '{}', client, async () => {
    throw new Error('provider detail must not leak');
  }), /provider detail must not leak/);
  assert.deepEqual(client.calls.map(([name]) => name), ['claim_stripe_webhook_event', 'quarantine_stripe_webhook_event']);
  assert.equal(client.calls[1]?.[1].p_error_code, 'HANDLER_FAILED');
});

test('webhook ledger quarantines an uncertain completion instead of rerunning automatically', async () => {
  const client = clientWith(
    { data: 'claimed', error: null },
    { data: false, error: null },
    { data: true, error: null },
  );
  await assert.rejects(withStripeWebhookClaim(event, '{}', client, async () => undefined), StripeWebhookClaimError);
  assert.deepEqual(client.calls.map(([name]) => name), [
    'claim_stripe_webhook_event', 'complete_stripe_webhook_event', 'quarantine_stripe_webhook_event',
  ]);
});
