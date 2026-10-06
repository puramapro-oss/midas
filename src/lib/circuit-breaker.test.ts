import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CircuitBreaker,
  CircuitOpenError,
  getCircuitBreaker,
  getServiceStatus,
  resetAllCircuitBreakers,
} from './circuit-breaker.ts';

const fail = async () => {
  throw new Error('boom');
};
const ok = async () => 'ok';

test('starts closed and stays closed on repeated success', async () => {
  const cb = new CircuitBreaker('t-closed', { failureThreshold: 3, resetTimeoutMs: 1000 });
  assert.equal(cb.getState(), 'closed');
  await cb.execute(ok);
  await cb.execute(ok);
  assert.equal(cb.getState(), 'closed');
});

test('opens after reaching the failure threshold', async () => {
  const cb = new CircuitBreaker('t-open', { failureThreshold: 3, resetTimeoutMs: 10_000 });
  for (let i = 0; i < 3; i++) {
    await assert.rejects(() => cb.execute(fail));
  }
  assert.equal(cb.getState(), 'open');
});

test('a success resets the failure counter while closed (no premature opening)', async () => {
  const cb = new CircuitBreaker('t-reset-counter', { failureThreshold: 3, resetTimeoutMs: 10_000 });
  await assert.rejects(() => cb.execute(fail));
  await assert.rejects(() => cb.execute(fail));
  await cb.execute(ok); // reset failureCount to 0
  await assert.rejects(() => cb.execute(fail));
  assert.equal(cb.getState(), 'closed'); // only 1 consecutive failure since the reset
});

test('rejects fast with CircuitOpenError while open and before the reset timeout', async () => {
  const cb = new CircuitBreaker('t-fast-reject', { failureThreshold: 1, resetTimeoutMs: 10_000 });
  await assert.rejects(() => cb.execute(fail));
  assert.equal(cb.getState(), 'open');
  await assert.rejects(() => cb.execute(ok), CircuitOpenError);
});

test('transitions to half-open after the reset timeout, then closes on success', async () => {
  const cb = new CircuitBreaker('t-half-open', { failureThreshold: 1, resetTimeoutMs: 10 });
  await assert.rejects(() => cb.execute(fail));
  assert.equal(cb.getState(), 'open');
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(cb.getState(), 'half-open');
  await cb.execute(ok);
  assert.equal(cb.getState(), 'closed');
});

test('a failure while half-open reopens immediately', async () => {
  const cb = new CircuitBreaker('t-half-open-fail', { failureThreshold: 1, resetTimeoutMs: 10 });
  await assert.rejects(() => cb.execute(fail));
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(cb.getState(), 'half-open');
  await assert.rejects(() => cb.execute(fail));
  assert.equal(cb.getState(), 'open');
});

test('reset() forces the circuit back to closed with counters cleared', async () => {
  const cb = new CircuitBreaker('t-manual-reset', { failureThreshold: 1, resetTimeoutMs: 10_000 });
  await assert.rejects(() => cb.execute(fail));
  assert.equal(cb.getState(), 'open');
  cb.reset();
  assert.equal(cb.getState(), 'closed');
  assert.equal(cb.getStatus().failureCount, 0);
});

test('getStatus reports timestamps and the next retry time while open', async () => {
  const cb = new CircuitBreaker('t-status', { failureThreshold: 1, resetTimeoutMs: 5_000 });
  await assert.rejects(() => cb.execute(fail));
  const status = cb.getStatus();
  assert.equal(status.name, 't-status');
  assert.equal(status.state, 'open');
  assert.ok(status.lastFailureTime);
  assert.ok(status.nextRetryTime);
});

test('getCircuitBreaker returns the same instance for the same name (singleton registry)', () => {
  const a = getCircuitBreaker('t-singleton');
  const b = getCircuitBreaker('t-singleton');
  assert.equal(a, b);
});

test('resetAllCircuitBreakers closes every registered breaker', async () => {
  const cb = getCircuitBreaker('t-reset-all', { failureThreshold: 1, resetTimeoutMs: 10_000 });
  await assert.rejects(() => cb.execute(fail));
  assert.equal(cb.getState(), 'open');
  resetAllCircuitBreakers();
  assert.equal(cb.getState(), 'closed');
  assert.ok('t-reset-all' in getServiceStatus());
});
