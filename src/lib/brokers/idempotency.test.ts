import test from 'node:test';
import assert from 'node:assert/strict';
import { generateClientOrderId, InMemoryIdempotencyStore } from './idempotency.ts';

test('generateClientOrderId is deterministic for the same inputs', () => {
  const a = generateClientOrderId('user-1', 'decision-1', 0);
  const b = generateClientOrderId('user-1', 'decision-1', 0);
  assert.equal(a, b);
});

test('generateClientOrderId differs across users, decisions, or attempts', () => {
  const base = generateClientOrderId('user-1', 'decision-1', 0);
  assert.notEqual(base, generateClientOrderId('user-2', 'decision-1', 0));
  assert.notEqual(base, generateClientOrderId('user-1', 'decision-2', 0));
  assert.notEqual(base, generateClientOrderId('user-1', 'decision-1', 1));
});

test('reserve returns true only once for the same key (duplicate prevention)', async () => {
  const store = new InMemoryIdempotencyStore();
  assert.equal(await store.reserve('KEY-1'), true);
  assert.equal(await store.reserve('KEY-1'), false);
  assert.equal(await store.reserve('KEY-2'), true);
});

test('record then getBrokerOrderId round-trips the broker order id', async () => {
  const store = new InMemoryIdempotencyStore();
  await store.reserve('KEY-1');
  await store.record('KEY-1', 'BROKER-ORDER-1');
  assert.equal(await store.getBrokerOrderId('KEY-1'), 'BROKER-ORDER-1');
});

test('getBrokerOrderId returns null for an unknown key', async () => {
  const store = new InMemoryIdempotencyStore();
  assert.equal(await store.getBrokerOrderId('unknown'), null);
});
