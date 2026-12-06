import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { createRequire } from 'node:module';
import { createElement, act } from 'react';
import { createRoot } from 'react-dom/client';

interface TestDOM { window: Window & typeof globalThis }
const { JSDOM } = createRequire(import.meta.url)('jsdom') as {
  JSDOM: new (html: string, options: { url: string }) => TestDOM;
};
type Payload = { eventType: 'UPDATE'; new: { id: string } };
const channels: FakeChannel[] = [];
class FakeChannel {
  subscriptions = 0;
  removed = false;
  status!: (value: string) => void;
  payload!: (value: Payload) => void;
  on(_type: string, _config: unknown, callback: FakeChannel['payload']) { this.payload = callback; return this; }
  subscribe(callback?: FakeChannel['status']) { this.subscriptions++; if (callback) this.status = callback; return this; }
}
mock.module('@/lib/supabase/client', { namedExports: { createClient: () => ({
  channel: () => { const channel = new FakeChannel(); channels.push(channel); return channel; },
  removeChannel: async (channel: FakeChannel) => { channel.removed = true; },
}) } });
const { useRealtime } = await import('./useRealtime.ts');

async function harness(run: (render: (id: string | null) => Promise<void>, events: string[], timers: Map<number, () => void>, unmount: () => Promise<void>) => Promise<void>) {
  const dom = new JSDOM('<div id="root"></div>', { url: 'https://midas.test' });
  const descriptors = new Map<string, PropertyDescriptor | undefined>();
  const timers = new Map<number, () => void>(); let timerId = 0;
  for (const [key, value] of Object.entries({ window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true,
    setTimeout: (callback: () => void) => { timers.set(++timerId, callback); return timerId; },
    clearTimeout: (id: number) => { timers.delete(id); },
  })) {
    descriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  const events: string[] = [];
  function Probe({ id }: { id: string | null }) {
    useRealtime({ table: 'profiles', filter: id ? `id=eq.${id}` : undefined, enabled: !!id,
      onUpdate: (payload) => { assert.ok('id' in payload.new); events.push(`${id}:${payload.new.id}`); },
    });
    return null;
  }
  const root = createRoot(dom.window.document.getElementById('root')!);
  let mounted = true;
  const unmount = async () => { if (mounted) { mounted = false; await act(async () => root.unmount()); } };
  try {
    await run(async (id) => { await act(async () => root.render(createElement(Probe, { id }))); }, events, timers, unmount);
  } finally {
    await unmount(); dom.window.close(); channels.length = 0;
    for (const [key, descriptor] of descriptors) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
}
test('logout cancels retries and ignores already queued callbacks from the closed channel', async () => {
  await harness(async (render, events, timers) => {
    await render('synthetic-a'); const a = channels[0];
    a.status('CHANNEL_ERROR'); const queued = [...timers.values()][0];
    await render(null);
    assert.equal(timers.size, 0); assert.equal(a.removed, true);
    queued(); a.status('CHANNEL_ERROR'); a.payload({ eventType: 'UPDATE', new: { id: 'synthetic-a' } });
    assert.equal(a.subscriptions, 1); assert.equal(timers.size, 0); assert.deepEqual(events, []);
  });
});
test('a delayed event from A cannot reach the callback for account B', async () => {
  await harness(async (render, events) => {
    await render('synthetic-a'); const a = channels[0];
    await render('synthetic-b'); const b = channels[1];
    a.payload({ eventType: 'UPDATE', new: { id: 'synthetic-a' } });
    b.payload({ eventType: 'UPDATE', new: { id: 'synthetic-b' } });
    assert.deepEqual(events, ['synthetic-b:synthetic-b']); assert.equal(a.removed, true);
  });
});
test('unmount cancels the single pending retry, even after repeated channel errors', async () => {
  await harness(async (render, _events, timers, unmount) => {
    await render('synthetic-a'); const a = channels[0];
    a.status('CHANNEL_ERROR'); a.status('CHANNEL_ERROR');
    assert.equal(timers.size, 1);
    await unmount(); assert.equal(timers.size, 0); assert.equal(a.removed, true);
  });
});
test('a successful subscription cancels an obsolete pending retry', async () => {
  await harness(async (render, _events, timers) => {
    await render('synthetic-a'); const a = channels[0];
    a.status('CHANNEL_ERROR'); assert.equal(timers.size, 1);
    a.status('SUBSCRIBED'); assert.equal(timers.size, 0); assert.equal(a.subscriptions, 1);
  });
});
