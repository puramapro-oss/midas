import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assertPersistenceResult } from './persistence-result';

test('accepts a confirmed Supabase result', () => {
  assert.doesNotThrow(() => assertPersistenceResult({ data: null, error: null }));
});

test('rejects a resolved Supabase error without exposing provider details', () => {
  assert.throws(
    () => assertPersistenceResult({ data: null, error: { code: '42501', message: 'private provider detail' } }),
    (error: unknown) => error instanceof Error && error.message === 'STRIPE_PERSISTENCE_FAILED',
  );
});

test('rejects a missing or structurally indeterminate result', () => {
  for (const result of [undefined, null, {}, { data: null }]) {
    assert.throws(() => assertPersistenceResult(result), /STRIPE_PERSISTENCE_FAILED/);
  }
});
