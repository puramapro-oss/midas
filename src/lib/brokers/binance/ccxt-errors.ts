// =============================================================================
// MIDAS — Binance connector: ccxt error → typed BrokerError taxonomy
// ccxt errors are never rethrown as-is: they can embed raw exchange payloads
// (see errors.ts header) and withRetry() only recognizes BrokerError.retryable,
// so an unmapped ccxt error silently never retries even when the failure is
// transient (network blip, rate limit, maintenance window).
// =============================================================================

import ccxt from 'ccxt';
import {
  BrokerAuthError,
  BrokerConnectionError,
  BrokerError,
  BrokerRateLimitError,
  BrokerTimeoutError,
  BrokerValidationError,
} from '../errors.ts';

/** No reliable Retry-After from ccxt's generic error — conservative fixed backoff. */
const DEFAULT_RATE_LIMIT_RETRY_AFTER_MS = 1_000;

export function mapCcxtError(error: unknown): BrokerError {
  if (error instanceof BrokerError) return error;

  if (
    error instanceof ccxt.AuthenticationError ||
    error instanceof ccxt.PermissionDenied ||
    error instanceof ccxt.AccountSuspended
  ) {
    return new BrokerAuthError('Identifiants Binance refusés');
  }

  if (error instanceof ccxt.RateLimitExceeded || error instanceof ccxt.DDoSProtection) {
    return new BrokerRateLimitError(DEFAULT_RATE_LIMIT_RETRY_AFTER_MS, 'Limite de requêtes Binance atteinte');
  }

  if (error instanceof ccxt.RequestTimeout) {
    return new BrokerTimeoutError('Délai de réponse Binance dépassé');
  }

  if (error instanceof ccxt.NetworkError || error instanceof ccxt.OnMaintenance) {
    return new BrokerConnectionError('Binance temporairement indisponible');
  }

  if (
    error instanceof ccxt.BadSymbol ||
    error instanceof ccxt.InvalidOrder ||
    error instanceof ccxt.ArgumentsRequired ||
    error instanceof ccxt.BadRequest ||
    error instanceof ccxt.InsufficientFunds ||
    error instanceof ccxt.OrderNotFound
  ) {
    return new BrokerValidationError('Requête Binance refusée');
  }

  if (error instanceof Error) {
    return new BrokerError('BROKER_UNKNOWN', 'Résultat Binance inconnu', false);
  }

  return new BrokerError('BROKER_UNKNOWN', 'Erreur Binance inconnue', false);
}
