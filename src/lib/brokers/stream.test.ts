import test from 'node:test';
import assert from 'node:assert/strict';
import { SimulatedMarketDataStream } from './stream.ts';

test('a fresh stream starts connected and delivers ticks to subscribers', () => {
  const stream = new SimulatedMarketDataStream();
  const ticks: number[] = [];
  stream.subscribe('BTC/USDT', (snapshot) => ticks.push(snapshot.price));
  stream.emit('BTC/USDT', 64_000, 1);
  assert.deepEqual(ticks, [64_000]);
});

test('disconnect stops delivery until reconnect completes', async () => {
  const stream = new SimulatedMarketDataStream();
  const ticks: number[] = [];
  stream.subscribe('BTC/USDT', (snapshot) => ticks.push(snapshot.price));

  stream.simulateDisconnect('network drop');
  assert.equal(stream.status(), 'disconnected');
  stream.emit('BTC/USDT', 1, 1);
  assert.deepEqual(ticks, []);

  await stream.reconnect({ maxAttempts: 1, baseDelayMs: 0, maxDelayMs: 0, isRetryable: () => true });
  assert.equal(stream.status(), 'connected');
  stream.emit('BTC/USDT', 64_500, 2);
  assert.deepEqual(ticks, [64_500]);
});

test('reconnect resubscribes every symbol that was subscribed before the drop', () => {
  const stream = new SimulatedMarketDataStream();
  stream.subscribe('BTC/USDT', () => {});
  stream.subscribe('ETH/USDT', () => {});
  stream.simulateDisconnect('drop');
  assert.deepEqual(stream.subscribedSymbols().sort(), ['BTC/USDT', 'ETH/USDT']);
});

test('onStatusChange is notified through disconnecting and reconnecting', async () => {
  const stream = new SimulatedMarketDataStream();
  const statuses: string[] = [];
  stream.onStatusChange((status) => statuses.push(status));

  stream.simulateDisconnect('drop');
  await stream.reconnect({ maxAttempts: 1, baseDelayMs: 0, maxDelayMs: 0, isRetryable: () => true });

  assert.deepEqual(statuses, ['disconnected', 'reconnecting', 'connected']);
});

test('reconnect retries with backoff until connectFn succeeds', async () => {
  let attempts = 0;
  const stream = new SimulatedMarketDataStream(async () => {
    attempts += 1;
    if (attempts < 3) throw new Error('still down');
  });
  stream.simulateDisconnect('drop');
  await stream.reconnect({ maxAttempts: 5, baseDelayMs: 0, maxDelayMs: 0, isRetryable: () => true });
  assert.equal(attempts, 3);
  assert.equal(stream.status(), 'connected');
});
