type PersistenceResult = {
  data?: unknown;
  error?: unknown;
};

/**
 * Supabase resolves rejected database operations as `{ data, error }`.
 * Webhook handlers must turn both a reported error and an indeterminate/missing
 * result into an exception so the durable ledger quarantines the event.
 */
export function assertPersistenceResult(
  result: unknown,
  errorCode = 'STRIPE_PERSISTENCE_FAILED',
): asserts result is PersistenceResult {
  if (!result || typeof result !== 'object' || !('error' in result) || (result as PersistenceResult).error) {
    throw new Error(errorCode);
  }
}
