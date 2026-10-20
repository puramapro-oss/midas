import { createHash, randomUUID } from 'node:crypto';
import type Stripe from 'stripe';

type RpcResult = PromiseLike<{ data: unknown; error: unknown }>;
type LedgerClient = { rpc(name: string, args: Record<string, unknown>): RpcResult };

type ClaimState = 'claimed' | 'completed' | 'processing' | 'manual_review' | 'conflict';

const SUPPORTED_EVENT_TYPES = new Set([
  'checkout.session.completed', 'invoice.paid', 'invoice.payment_failed',
  'customer.subscription.created', 'customer.subscription.updated',
  'customer.subscription.deleted', 'charge.refunded', 'account.updated',
  'transfer.created', 'transfer.reversed', 'payout.paid', 'payout.failed',
]);

export function isSupportedStripeEvent(type: string): boolean {
  return SUPPORTED_EVENT_TYPES.has(type);
}

export class StripeWebhookClaimError extends Error {
  readonly state: Exclude<ClaimState, 'claimed' | 'completed'> | 'unavailable';

  constructor(state: Exclude<ClaimState, 'claimed' | 'completed'> | 'unavailable') {
    super(`STRIPE_WEBHOOK_${state.toUpperCase()}`);
    this.name = 'StripeWebhookClaimError';
    this.state = state;
  }
}

function objectId(event: Stripe.Event): string {
  const object = event.data.object as { id?: unknown };
  return typeof object.id === 'string' && object.id ? object.id : 'unknown';
}

/**
 * Runs a financial webhook at most once automatically. An interrupted or failed
 * attempt is deliberately left for operator reconciliation: blindly retrying a
 * handler after an uncertain side effect could duplicate money or permissions.
 */
export async function withStripeWebhookClaim(
  event: Stripe.Event,
  rawBody: string,
  client: LedgerClient,
  handler: () => Promise<void>,
): Promise<'processed' | 'duplicate'> {
  const claimToken = randomUUID();
  const payloadSha256 = createHash('sha256').update(rawBody).digest('hex');
  const { data, error } = await client.rpc('claim_stripe_webhook_event', {
    p_event_id: event.id,
    p_event_type: event.type,
    p_object_id: objectId(event),
    p_payload_sha256: payloadSha256,
    p_claim_token: claimToken,
  });
  if (error || typeof data !== 'string') throw new StripeWebhookClaimError('unavailable');
  const state = data as ClaimState;
  if (state === 'completed') return 'duplicate';
  if (state !== 'claimed') throw new StripeWebhookClaimError(state);

  try {
    await handler();
    const completion = await client.rpc('complete_stripe_webhook_event', {
      p_event_id: event.id,
      p_claim_token: claimToken,
    });
    if (completion.error || completion.data !== true) {
      throw new StripeWebhookClaimError('unavailable');
    }
    return 'processed';
  } catch (error) {
    await client.rpc('quarantine_stripe_webhook_event', {
      p_event_id: event.id,
      p_claim_token: claimToken,
      p_error_code: error instanceof StripeWebhookClaimError ? error.message : 'HANDLER_FAILED',
    }).then(() => undefined, () => undefined);
    throw error;
  }
}
