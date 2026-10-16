import test from 'node:test';
import assert from 'node:assert/strict';
import { getCurrentIndex } from './fear-greed';

test('Fear & Greed requests the canonical path without relaxing the no-redirect transport', async t => {
  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request, options?: RequestInit) => {
    assert.equal(new URL(String(input)).pathname, '/fng/');
    assert.equal(options?.redirect, 'error');
    return Response.json({ name: 'Synthetic', metadata: { error: null }, data: [{
      value: '50', value_classification: 'Neutral', timestamp: String(Math.floor(Date.now() / 1000)),
    }] });
  });
  assert.equal((await getCurrentIndex()).value, 50);
});
