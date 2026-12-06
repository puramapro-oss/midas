import test from 'node:test';
import assert from 'node:assert/strict';
import { validateCredentials, redactCredentials } from './credentials.ts';
import { BrokerValidationError } from './errors.ts';

test('valid binance credentials parse and default testnet to true', () => {
  const creds = validateCredentials('binance', { apiKey: 'a'.repeat(20), secret: 'b'.repeat(20) });
  assert.equal(creds.testnet, true);
});

test('binance credentials reject a too-short api key', () => {
  assert.throws(() => validateCredentials('binance', { apiKey: 'short', secret: 'b'.repeat(20) }), BrokerValidationError);
});

test('valid metaapi credentials parse with sandbox region default', () => {
  const creds = validateCredentials('metaapi', { token: 'x'.repeat(20), accountId: 'acc-1' });
  assert.equal(creds.region, 'sandbox');
});

test('metaapi credentials accept provider-sized tokens but retain a finite bound', () => {
  assert.equal(validateCredentials('metaapi', {
    token: 'x'.repeat(4096), accountId: 'acc-1',
  }).token.length, 4096);
  assert.throws(() => validateCredentials('metaapi', {
    token: 'x'.repeat(4097), accountId: 'acc-1',
  }), BrokerValidationError);
});

test('metaapi credentials reject a missing accountId', () => {
  assert.throws(() => validateCredentials('metaapi', { token: 'x'.repeat(20), accountId: '' }), BrokerValidationError);
});

test('valid fundednext credentials parse with an explicit program phase', () => {
  const creds = validateCredentials('fundednext', { login: '12345', password: 'secret', server: 'FundedNext-Live', programPhase: 'evaluation' });
  assert.equal(creds.programPhase, 'evaluation');
});

test('fundednext credentials reject an invalid program phase', () => {
  assert.throws(
    () => validateCredentials('fundednext', { login: '12345', password: 'secret', server: 'FundedNext-Live', programPhase: 'not-a-phase' }),
    BrokerValidationError,
  );
});

test('redactCredentials never leaks raw secret strings', () => {
  const redacted = redactCredentials({ apiKey: 'super-secret-value', testnet: true });
  assert.equal(redacted.apiKey, '[redacted]');
  assert.equal(redacted.testnet, true);
  assert.ok(JSON.stringify(redacted).indexOf('super-secret-value') === -1);
});
