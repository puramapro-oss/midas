import assert from 'node:assert/strict';
import { test } from 'node:test';
import { agentRequestLifetime } from './request-lifetime.ts';

test('Local cancellation does not wait for an unresponsive agent and forbids later work', async () => {
  const controller = new AbortController();
  const lifetime = agentRequestLifetime(controller.signal);
  let finish!: () => void;
  const wait = lifetime.run(() => new Promise<void>(resolve => { finish = resolve; }));
  await Promise.resolve(); controller.abort();
  await assert.rejects(wait, /AGENTS_CANCELLED/);
  finish(); let started = false;
  await assert.rejects(lifetime.run(async () => { started = true; }), /AGENTS_CANCELLED/);
  assert.equal(started, false); lifetime.dispose();
});

test('Local deadline is explicit, bounded and not an upstream cancellation receipt', async () => {
  const lifetime = agentRequestLifetime(new AbortController().signal, 5);
  await assert.rejects(lifetime.run(() => new Promise(() => {})), /AGENTS_TIMEOUT/);
  lifetime.dispose();
});

test('Terminal failure closes waiting siblings and forbids starting subsequent publication', async () => {
  const controller = new AbortController();
  const lifetime = agentRequestLifetime(controller.signal);
  let finish!: () => void;
  let published = false;
  const sibling = lifetime.run(() => new Promise<void>(resolve => { finish = resolve; }))
    .then(() => lifetime.run(async () => { published = true; }));
  await Promise.resolve();
  lifetime.dispose(); // failure response sent before later abort or provider reply
  controller.abort(); finish();
  await assert.rejects(sibling, /AGENTS_CANCELLED/);
  await assert.rejects(lifetime.run(async () => { published = true; }), /AGENTS_CANCELLED/);
  assert.equal(published, false);
});
