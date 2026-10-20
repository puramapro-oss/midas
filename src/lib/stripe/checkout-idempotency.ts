export function checkoutIdempotencyKey(
  _userId: string,
  _plan: 'pro' | 'ultra',
  _period: 'monthly' | 'yearly',
  requestId: string,
): string {
  // Keep the client-generated UUID byte-for-byte during the transition. The
  // previous binary sent this value directly to Stripe; changing its format
  // during a rollback would create a second Checkout Session for one intent.
  // Stripe rejects reuse with different parameters, while the server-authored
  // Checkout payload remains bound to the authenticated account.
  return requestId;
}
