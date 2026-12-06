import assert from 'node:assert/strict';
import test from 'node:test';
import { publicObservation } from './public-observation.ts';
import type { AgentResult } from './types';

const now = Date.now();
const result = (): AgentResult => ({ agent_name: 'macro', signal: 'neutral', score: 0, confidence: 0,
  reasoning: 'PRIVATE_MODEL_CANARY', timestamp: new Date(now),
  data: { available: true, sources: [{ available: true, source: 'https://example.invalid/public', observed_at: new Date(now - 1000).toISOString() }] } });
test('public dispatcher projection preserves provenance and unknown validity without model/private text', () => {
  const projected = publicObservation(result(), 'BTC/USDT', now);
  assert.ok(projected);
  assert.equal(JSON.stringify(projected).includes('PRIVATE'), false);
  assert.deepEqual(projected.data?.sources, [{ source: 'https://example.invalid/public', observed_at: new Date(now - 1000).toISOString(), valid_until: null }]);
  assert.equal(projected.data?.confidence_kind, 'heuristic_uncalibrated');
});
test('personal/unknown/invalid sources cannot become public observations', () => {
  for (const name of ['memory', 'risk', 'execution', 'calendar']) assert.equal(publicObservation({ ...result(), agent_name: name }, 'BTC/USDT', now), null);
  for (const data of [{}, { available: false }, { available: true, sources: [] }, { ...result().data, error: 'failure' }])
    assert.equal(publicObservation({ ...result(), data }, 'BTC/USDT', now), null);
  for (const source of ['http://example.invalid', 'https://user:private@example.invalid', 'invalid']) {
    const r = result(); r.data.sources = [{ available: true, source, observed_at: new Date(now).toISOString() }];
    assert.equal(publicObservation(r, 'BTC/USDT', now), null);
  }
  assert.equal(publicObservation({ ...result(), score: Infinity }, 'BTC/USDT', now), null);
});

test('contradictory availability or direction cannot be laundered into the public bus', () => {
  for (const availability of ['unavailable', 'unknown', null]) {
    const r = result(); r.data.availability = availability;
    assert.equal(publicObservation(r, 'BTC/USDT', now), null);
  }
  for (const [signal, score] of [['neutral', 0.4], ['bullish', -0.4], ['bearish', 0.4]] as const)
    assert.equal(publicObservation({ ...result(), signal, score }, 'BTC/USDT', now), null);
  for (const name of ['macro', 'defi']) {
    const r = result(); r.agent_name = name; r.data.availability = 'partial';
    assert.ok(publicObservation(r, 'BTC/USDT', now));
  }
});
