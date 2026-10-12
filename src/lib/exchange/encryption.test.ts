import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { encrypt, decrypt } from './encryption.ts';

// Runs in an isolated test process. Never reads the inherited key or an env file.
beforeEach(() => { process.env.ENCRYPTION_KEY = 'ab'.repeat(32); });
test('synthetic credentials round-trip, have independent IVs, and reject a changed key or payload', () => {
  const first = encrypt('synthetic-connector-credential');
  const second = encrypt('synthetic-connector-credential');
  assert.notEqual(first.iv, second.iv);
  assert.equal(decrypt(first.encrypted, first.iv), 'synthetic-connector-credential');
  const changed = (first.encrypted[0] === '0' ? '1' : '0') + first.encrypted.slice(1);
  assert.throws(() => decrypt(changed, first.iv));
  process.env.ENCRYPTION_KEY = 'cd'.repeat(32);
  assert.throws(() => decrypt(first.encrypted, first.iv));
  process.env.ENCRYPTION_KEY = 'ab'.repeat(32);
});
test('rejects malformed encodings instead of silently truncating their bytes', () => {
  const value = encrypt('synthetic-only');
  for (const input of [value.encrypted + ':ignored', value.encrypted + 'zz', value.encrypted + '0']) {
    assert.throws(() => decrypt(input, value.iv), /Invalid encrypted data format/);
  }
  for (const iv of [value.iv + 'zz', value.iv.slice(1), 'zz'.repeat(16)]) {
    assert.throws(() => decrypt(value.encrypted, iv), /Invalid encrypted data format/);
  }
});
test('invalid configuration fails without exposing its value', () => {
  for (const key of ['', 'ab'.repeat(32) + 'zz', 'z'.repeat(64), 'ab'.repeat(31)]) {
    process.env.ENCRYPTION_KEY = key;
    assert.throws(() => encrypt('synthetic-only'), (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.equal(error.message, 'ENCRYPTION_KEY must be a 32-byte hex key'); return true;
    });
  }
  process.env.ENCRYPTION_KEY = 'ab'.repeat(32);
});
test('empty plaintext uses the same authenticated round-trip contract', () => {
  const value = encrypt('');
  assert.equal(decrypt(value.encrypted, value.iv), '');
});
