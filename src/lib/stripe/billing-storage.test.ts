import assert from 'node:assert/strict';
import test from 'node:test';
import { assertBillingStorageAvailable } from './billing-storage.ts';

test('missing or uncertain billing prerequisites fail closed without financial RPCs', async () => {
  for (const result of [{ data: false, error: null }, { data: null, error: { code: 'PGRST202' } },
    { data: 'true', error: null }, { data: true, error: {} }]) {
    const calls: string[] = [];
    await assert.rejects(assertBillingStorageAvailable({ rpc: async name => { calls.push(name); return result; } }),
      /BILLING_STORAGE_UNAVAILABLE/);
    assert.deepEqual(calls, ['billing_storage_available']);
  }
});
test('an explicit true storage probe is accepted without granting any entitlement', async () => {
  await assertBillingStorageAvailable({ rpc: async () => ({ data: true, error: null }) });
});
