import test from 'node:test';
import assert from 'node:assert/strict';
import ccxt from 'ccxt';
import { mapCcxtError } from './ccxt-errors.ts';
import {
  BrokerAuthError,
  BrokerConnectionError,
  BrokerError,
  BrokerRateLimitError,
  BrokerTimeoutError,
  BrokerValidationError,
} from '../errors.ts';

test('auth-family ccxt errors map to BrokerAuthError (non-retryable)', () => {
  for (const E of [ccxt.AuthenticationError, ccxt.PermissionDenied, ccxt.AccountSuspended]) {
    const mapped = mapCcxtError(new E('bad creds'));
    assert.ok(mapped instanceof BrokerAuthError, E.name);
    assert.equal(mapped.retryable, false);
  }
});

test('rate-limit ccxt errors map to BrokerRateLimitError (retryable, with retryAfterMs)', () => {
  for (const E of [ccxt.RateLimitExceeded, ccxt.DDoSProtection]) {
    const mapped = mapCcxtError(new E('slow down'));
    assert.ok(mapped instanceof BrokerRateLimitError, E.name);
    assert.equal(mapped.retryable, true);
    assert.ok(mapped.retryAfterMs > 0);
  }
});

test('timeout maps to BrokerTimeoutError, network/maintenance maps to BrokerConnectionError, both retryable', () => {
  assert.ok(mapCcxtError(new ccxt.RequestTimeout('slow')) instanceof BrokerTimeoutError);
  for (const E of [ccxt.NetworkError, ccxt.OnMaintenance]) {
    const mapped = mapCcxtError(new E('down'));
    assert.ok(mapped instanceof BrokerConnectionError, E.name);
    assert.equal(mapped.retryable, true);
  }
});

test('request-shape errors map to BrokerValidationError (non-retryable)', () => {
  for (const E of [ccxt.BadSymbol, ccxt.InvalidOrder, ccxt.ArgumentsRequired, ccxt.BadRequest, ccxt.InsufficientFunds, ccxt.OrderNotFound]) {
    const mapped = mapCcxtError(new E('nope'));
    assert.ok(mapped instanceof BrokerValidationError, E.name);
    assert.equal(mapped.retryable, false);
  }
});

test('an already-mapped BrokerError passes through unchanged (no double-wrapping)', () => {
  const original = new BrokerAuthError('already typed');
  assert.equal(mapCcxtError(original), original);
});

test('unrecognized errors fall back to a non-retryable BrokerError, never crash', () => {
  const mapped = mapCcxtError(new Error('something exotic'));
  assert.ok(mapped instanceof BrokerError);
  assert.equal(mapped.retryable, false);
  assert.equal(mapCcxtError('not even an Error instance').code, 'BROKER_UNKNOWN');
});
