import assert from 'node:assert/strict';
import { beforeEach, mock, test } from 'node:test';

let validationError: Error | null = null;
let encryptionError = false;
let authenticated = true;
const writes: string[] = [];
const input = { provider: 'kraken', environment: 'mainnet_readonly', label: 'Synthetic', apiKey: 'synthetic-key', secret: 'synthetic-secret' };
mock.module('next/headers', { namedExports: { cookies: async () => ({ getAll: () => [] }) } });
mock.module('@/lib/supabase/request-client', { namedExports: { createReadOnlyServerClient: () => ({
  auth: { getUser: async () => ({ data: { user: authenticated ? { id: 'owner' } : null }, error: null }) },
  rpc: async (name: string) => { writes.push(name); return { data: 'connection-id', error: null }; },
}) } });
mock.module('@/lib/supabase/server', { namedExports: { createServiceClient: () => ({ schema: () => ({
  rpc: async (name: string) => { writes.push(name); return { data: 'connection-id', error: null }; },
}) }) } });
mock.module('@/lib/exchange/encryption', { namedExports: { encrypt: () => {
  if (encryptionError) throw new Error('ENCRYPTION_KEY must be a 32-byte hex key');
  return { encrypted: 'synthetic-ciphertext', iv: 'synthetic-iv' };
} } });
mock.module('@/lib/brokers/connection-validation', { namedExports: {
  validateBrokerConnection: async () => {
    if (validationError) throw validationError;
    return { input, verified: { provider: 'kraken', permissions: ['read'], ordersEnabled: false } };
  }, encryptedBrokerFields: () => ({ identifier: input.apiKey, secret: input.secret }),
} });
mock.module('@/lib/brokers/live-connection-validation', { namedExports: { validateKrakenLivePermissions: async () => undefined } });
const { POST } = await import('./route.ts');
const request = () => new Request('https://midas.purama.dev/api/broker-connections', {
  method: 'POST', body: JSON.stringify(input), headers: { 'content-type': 'application/json' },
});
beforeEach(() => { writes.length = 0; validationError = null; encryptionError = false; authenticated = true; });
test('missing encryption is a server configuration failure, never a provider authentication rejection', async () => {
  encryptionError = true;
  const response = await POST(request()); const body = await response.json();
  assert.equal(response.status, 503); assert.equal(body.code, 'BROKER_ENCRYPTION_UNAVAILABLE');
  assert.ok(!writes.includes('store_broker_connection'));
  assert.ok(!JSON.stringify(body).includes(input.secret));
});
for (const [message, code] of [
  ['kraken EAPI:Invalid nonce synthetic-secret', 'KRAKEN_NONCE_REJECTED'],
  ['kraken EAPI:Invalid key synthetic-secret', 'KRAKEN_AUTH_REJECTED'],
  ['kraken EGeneral:Permission denied synthetic-secret', 'BROKER_PERMISSION_DENIED'],
  ['VALIDATION_TIMEOUT', 'BROKER_VALIDATION_TIMEOUT'],
]) test(`returns only the safe failure code ${code}`, async () => {
  validationError = new Error(message);
  const response = await POST(request()); const body = await response.json();
  assert.equal(body.code, code); assert.ok(!JSON.stringify(body).includes('synthetic-secret'));
  assert.deepEqual(writes, ['record_broker_connection_failure']);
});
test('anonymous requests never validate or store credentials', async () => {
  authenticated = false; assert.equal((await POST(request())).status, 401); assert.deepEqual(writes, []);
});
test('read-only validation does not activate trading', async () => {
  const response = await POST(request()); const body = await response.json();
  assert.equal(response.status, 201); assert.equal(body.connection.ordersEnabled, false);
  assert.equal(body.connection.validationState, 'verified_read_only');
});
