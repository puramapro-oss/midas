import assert from 'node:assert/strict';
import test from 'node:test';
import { CircuitBreaker, CircuitOpenError } from '../circuit-breaker.ts';

function pendingCheck() {
  let succeed!: () => void;
  let fail!: (error: Error) => void;
  const promise = new Promise<void>((resolve, reject) => {
    succeed = resolve;
    fail = reject;
  });
  return { promise, succeed, fail };
}

test('only one health probe runs at a time until the configured recovery threshold', async (t) => {
  let now = 1_000;
  t.mock.method(Date, 'now', () => now);
  const circuit = new CircuitBreaker('fixture', {
    failureThreshold: 1,
    resetTimeoutMs: 100,
    halfOpenSuccessThreshold: 2,
  });
  const offline = async () => { throw new Error('offline'); };
  const skipped = t.mock.fn(async () => 'unexpected call');

  await assert.rejects(circuit.execute(offline), /offline/);
  now += 99;
  await assert.rejects(circuit.execute(skipped), CircuitOpenError);
  now += 1;
  const check = pendingCheck();
  const probe = circuit.execute(() => check.promise);
  await assert.rejects(circuit.execute(skipped), CircuitOpenError);
  assert.equal(skipped.mock.callCount(), 0);
  check.succeed();
  await probe;
  assert.equal(circuit.getState(), 'half-open');
  await assert.rejects(circuit.execute(offline), /offline/);
  assert.equal(circuit.getState(), 'open');
  now += 100;
  assert.equal(await circuit.execute(async () => 'ok'), 'ok');
  assert.equal(circuit.getStatus().successCount, 1);
  await circuit.execute(async () => 'ok');
  assert.equal(circuit.getState(), 'closed');
});

test('a delayed success from before the outage cannot certify recovery', async (t) => {
  let now = 1_000;
  t.mock.method(Date, 'now', () => now);
  const circuit = new CircuitBreaker('fixture', { failureThreshold: 1, resetTimeoutMs: 100 });
  const previous = pendingCheck();
  const oldCall = circuit.execute(() => previous.promise);
  await assert.rejects(circuit.execute(async () => { throw new Error('offline'); }), /offline/);
  now += 100;
  assert.equal(circuit.getState(), 'half-open');
  previous.succeed();
  await oldCall;
  assert.equal(circuit.getState(), 'half-open');
  assert.equal(circuit.getStatus().lastSuccessTime, null);
  await circuit.execute(async () => 'up');
  assert.equal(circuit.getState(), 'closed');
});

test('a check started before a manual reset still rejects its caller without reopening the circuit', async () => {
  const circuit = new CircuitBreaker('fixture', { failureThreshold: 1 });
  const previous = pendingCheck();
  const oldCall = circuit.execute(() => previous.promise);
  circuit.reset();
  previous.fail(new Error('old outage'));
  await assert.rejects(oldCall, /old outage/);
  assert.equal(circuit.getState(), 'closed');
  assert.equal(circuit.getStatus().failureCount, 0);
});

for (const value of [NaN, 0, 1.5]) {
  test(`rejects invalid failure threshold ${value}`, () => {
    assert.throws(() => new CircuitBreaker('bad', { failureThreshold: value }), RangeError);
  });
}
for (const value of [NaN, 0, 1.5]) {
  test(`rejects invalid recovery threshold ${value}`, () => {
    assert.throws(() => new CircuitBreaker('bad', { halfOpenSuccessThreshold: value }), RangeError);
  });
}
for (const value of [Infinity, -1, 0.1]) {
  test(`rejects invalid timeout ${value}`, () => {
    assert.throws(() => new CircuitBreaker('bad', { resetTimeoutMs: value }), RangeError);
  });
}
test('zero timeout permits an immediate recovery probe', async () => {
  const circuit = new CircuitBreaker('zero', { failureThreshold: 1, resetTimeoutMs: 0 });
  await assert.rejects(circuit.execute(async () => { throw new Error('offline'); }), /offline/);
  assert.equal(await circuit.execute(async () => 'ok'), 'ok');
  assert.equal(circuit.getState(), 'closed');
});
test('epoch timestamps are not lost', async (t) => {
  t.mock.method(Date, 'now', () => 0);
  const circuit = new CircuitBreaker('epoch', { failureThreshold: 1, resetTimeoutMs: 100 });
  await circuit.execute(async () => 1);
  await assert.rejects(circuit.execute(async () => { throw new Error('offline'); }), /offline/);
  const status = circuit.getStatus();
  assert.equal(status.lastFailureTime, new Date(0).toISOString());
  assert.equal(status.lastSuccessTime, new Date(0).toISOString());
  assert.equal(status.nextRetryTime, new Date(100).toISOString());
});
test('a throwing observer cannot hide a service failure', async () => {
  const error = new Error('service failure');
  const circuit = new CircuitBreaker('observer', { failureThreshold: 1, onStateChange() { throw new Error('observer'); } });
  await assert.rejects(circuit.execute(async () => { throw error; }), (observed) => observed === error);
  assert.equal(circuit.getState(), 'open');
});
test('a throwing observer cannot turn successful recovery into a failure', async () => {
  const circuit = new CircuitBreaker('observer', { failureThreshold: 1, resetTimeoutMs: 0, onStateChange(from, to) { if (to === 'closed') throw new Error('observer'); } });
  await assert.rejects(circuit.execute(async () => { throw new Error('offline'); }), /offline/);
  assert.equal(await circuit.execute(async () => 'ok'), 'ok');
  assert.equal(circuit.getState(), 'closed');
});
test('registry keys cannot alter the status object prototype', async () => {
  const { getCircuitBreaker, getServiceStatus } = await import('../circuit-breaker.ts');
  getCircuitBreaker('__proto__');
  assert.ok(Object.hasOwn(getServiceStatus(), '__proto__'));
});
