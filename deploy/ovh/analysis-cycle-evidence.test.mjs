import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizeAnalysisCycle } from './analysis-cycle-evidence.mjs';

function fixture() {
  return { ok: true, failures: 0, mode: 'education_only', decisions: ['BTC/USDT', 'ETH/USDT', 'SOL/USDT'].map(pair => ({
    pair, action: 'hold', score: 0, available: false, completion_verified: false, model_status: 'unavailable_fallback',
    agents: ['technical', 'sentiment', 'onchain', 'pattern', 'calendar', 'risk'].map(name => ({ name, admitted: false })),
  })) };
}
test('an unavailable or partial analysis is degraded even when requests and journal writes succeed', () => {
  const analysis = fixture();
  const empty = summarizeAnalysisCycle({ success: true }, analysis);
  assert.equal(empty.state, 'degraded'); assert.equal(empty.availableMarkets, 0);
  for (const d of analysis.decisions) { d.available = true; d.agents[0].admitted = true; }
  const partial = summarizeAnalysisCycle({ success: true }, analysis);
  assert.equal(partial.state, 'degraded'); assert.equal(partial.availableMarkets, 3);
  assert.equal(partial.modelReturnedMarkets, 0); assert.equal(partial.inferenceVerified, false);
});
test('complete source coverage still reports observation, never trading or inference readiness', () => {
  const analysis = fixture();
  for (const d of analysis.decisions) {
    d.available = true; d.model_status = 'returned_unverified';
    for (const agent of d.agents) agent.admitted = agent.name !== 'risk';
  }
  const summary = summarizeAnalysisCycle({ success: true }, analysis);
  assert.equal(summary.state, 'observing'); assert.equal(summary.fullObservationCoverage, true);
  assert.equal(summary.inferenceVerified, false); assert.equal(summary.mode, 'education_only');
});
test('failed, missing, duplicate, unsafe or inconsistent receipts cannot refresh the heartbeat', () => {
  for (const mutate of [
    a => { a.ok = false; }, a => { a.failures = 1; }, a => { a.decisions.pop(); },
    a => { a.decisions[0].pair = a.decisions[1].pair; }, a => { a.decisions[0].action = 'buy'; },
    a => { a.decisions[0].score = NaN; }, a => { a.decisions[0].available = true; },
    a => { a.decisions[0].agents.pop(); }, a => { a.decisions[0].agents[5].admitted = true; },
    a => { a.decisions[0].agents[0].name = 'risk'; }, a => { a.decisions[0].completion_verified = true; },
  ]) {
    const a = fixture(); mutate(a);
    assert.throws(() => summarizeAnalysisCycle({ success: true }, a));
  }
});
