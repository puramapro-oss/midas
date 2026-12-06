import assert from 'node:assert/strict';
import { test } from 'node:test';
import type Stripe from 'stripe';

import { withStripeWebhookClaim } from '@/lib/stripe/webhook-ledger';
import { handleTransferReversed } from './handlers-connect.ts';

const event = {
  id: 'evt_transfer_reversed',
  type: 'transfer.reversed',
  data: {
    object: {
      id: 'tr_fixture',
      metadata: { user_id: 'user-a' },
    },
  },
} as unknown as Stripe.Event;

test('a partial transfer reversal is quarantined and never marked complete', async () => {
  const rpcCalls: string[] = [];
  let withdrawalWasMarkedReversed = false;
  let notificationWasInserted = false;

  const client = {
    async rpc(name: string) {
      rpcCalls.push(name);
      if (name === 'claim_stripe_webhook_event') return { data: 'claimed', error: null };
      if (name === 'credit_wallet_on_withdrawal_failure') {
        return { data: null, error: { code: '42501' } };
      }
      return { data: true, error: null };
    },
    from(table: string) {
      if (table === 'connect_withdrawals') {
        const query = {
          select: () => query,
          update: () => {
            withdrawalWasMarkedReversed = true;
            return query;
          },
          eq: () => query,
          maybeSingle: async () => ({
            data: { id: 'wd_fixture', amount_eur: 25, status: 'processing' },
            error: null,
          }),
          then: (resolve: (value: unknown) => void) => resolve({ data: null, error: null }),
        };
        return query;
      }
      if (table === 'notifications') {
        return {
          async insert() {
            notificationWasInserted = true;
            return { data: null, error: null };
          },
        };
      }
      throw new Error(`unexpected table: ${table}`);
    },
  };

  await assert.rejects(
    withStripeWebhookClaim(event, '{}', client, () =>
      handleTransferReversed(event.data.object as Stripe.Transfer, client as never)),
    /STRIPE_PERSISTENCE_FAILED/,
  );

  assert.equal(withdrawalWasMarkedReversed, true, 'the test must exercise a real partial effect');
  assert.equal(notificationWasInserted, false, 'downstream notification must not claim success');
  assert.deepEqual(rpcCalls, [
    'claim_stripe_webhook_event',
    'credit_wallet_on_withdrawal_failure',
    'quarantine_stripe_webhook_event',
  ]);
});
