import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateCompositeScore, normalizeScore, calculateDirectionalScore } from './scoring.ts';
import type { AgentResult } from '@/lib/agents/types';
import { makeLcg, randMaybeSpecial } from '@/lib/test-utils/lcg';

function agent(name: string, score: number, confidence = 0.8, signal: AgentResult['signal'] = score > 0.15 ? 'bullish' : score < -0.15 ? 'bearish' : 'neutral'): AgentResult {
  return { agent_name: name, signal, score, confidence, reasoning: 'test', data: { available: true }, timestamp: new Date() };
}

test('the risk agent never contributes to the directional composite', () => {
  const without = calculateCompositeScore([agent('technical', 0.5), agent('sentiment', 0.5)]);
  const withRisk = calculateCompositeScore([agent('technical', 0.5), agent('sentiment', 0.5), agent('risk', -1, 1)]);
  assert.deepEqual(without.score, withRisk.score);
  assert.ok(!('risk' in withRisk.weighted_contributions));
});

test('out-of-range scores are excluded, nominal weights remain unchanged', () => {
  const invalid = calculateCompositeScore([agent('technical', 2), agent('sentiment', -2)]);
  assert.equal(invalid.available, false);
  assert.equal(invalid.confidence, 0);
  const nominal = calculateCompositeScore([agent('technical', 1), agent('sentiment', -1)]);
  assert.ok(Math.abs(nominal.score - 1 / 3) < 1e-12);
});

test('signal thresholds map the composite to bullish / bearish / neutral', () => {
  assert.equal(calculateCompositeScore([agent('technical', 0.5)]).signal, 'bullish');
  assert.equal(calculateCompositeScore([agent('technical', -0.5)]).signal, 'bearish');
  assert.equal(calculateCompositeScore([agent('technical', 0.1)]).signal, 'neutral');
});

test('unknown agents never create a weight or dilute observations', () => {
  const known = calculateCompositeScore([agent('technical', 1)]);
  assert.deepEqual(calculateCompositeScore([agent('technical', 1), agent('stranger', 0)]), known);
});

test('confidence is boosted by alignment and never exceeds 0.95', () => {
  const aligned = calculateCompositeScore([
    agent('technical', 0.5, 1), agent('sentiment', 0.5, 1), agent('onchain', 0.5, 1),
    agent('pattern', 0.5, 1), agent('calendar', 0.5, 1),
  ]);
  assert.ok(aligned.confidence <= 0.95);
  const divergent = calculateCompositeScore([
    agent('technical', 0.9, 1), agent('sentiment', -0.9, 1, 'bearish'),
  ]);
  assert.ok(aligned.confidence > divergent.confidence);
});

test('normalizeScore maps the input range onto [-1, 1] and clamps outside values', () => {
  assert.equal(normalizeScore(0), 0);
  assert.equal(normalizeScore(1), 1);
  assert.equal(normalizeScore(-1), -1);
  assert.equal(normalizeScore(5, 0, 10), 0);
  assert.equal(normalizeScore(50, 0, 100), 0);
});

test('directional score is zero unless the composite signal matches the direction', () => {
  const results = [agent('technical', 0.5)];
  assert.ok(calculateDirectionalScore(results, 'buy') > 0);
  assert.equal(calculateDirectionalScore(results, 'sell'), 0);
});

test('a single agent with a NaN score never poisons the whole composite (regression)', () => {
  // weightedSum += NaN rendait TOUT le composite NaN, meme pour les agents
  // sains restants dans la boucle. L'agent corrompu doit etre exclu, pas
  // propage. Corrige 2026-10-07.
  const healthy = calculateCompositeScore([agent('technical', 0.5), agent('sentiment', 0.5)]);
  const withCorrupted = calculateCompositeScore([
    agent('technical', 0.5), agent('sentiment', 0.5), agent('onchain', NaN),
  ]);
  assert.ok(Number.isFinite(withCorrupted.score), `score leaked non-finite: ${withCorrupted.score}`);
  assert.ok(Number.isFinite(withCorrupted.confidence), `confidence leaked non-finite: ${withCorrupted.confidence}`);
  assert.equal(withCorrupted.score, healthy.score, 'corrupted agent should be excluded, not just zeroed');
  assert.ok(!('onchain' in withCorrupted.weighted_contributions));
});

test('a single agent with Infinity confidence never poisons the whole composite (regression)', () => {
  const result = calculateCompositeScore([
    agent('technical', 0.5), agent('sentiment', 0.5), agent('pattern', 0.3, Infinity),
  ]);
  assert.ok(Number.isFinite(result.score), `score leaked non-finite: ${result.score}`);
  assert.ok(Number.isFinite(result.confidence), `confidence leaked non-finite: ${result.confidence}`);
});

test('property: NaN/Infinity on a random subset of agents never leaks into the composite (fuzz, LCG seed=53, 2000 tirages)', () => {
  const rng = makeLcg(53);
  const ROUNDS = 2000;
  const names = ['technical', 'sentiment', 'onchain', 'pattern', 'calendar'];

  for (let i = 0; i < ROUNDS; i++) {
    const results = names.map((name) =>
      agent(name, randMaybeSpecial(rng, -1, 1), Math.abs(randMaybeSpecial(rng, 0, 1)))
    );
    const composite = calculateCompositeScore(results);

    assert.ok(Number.isFinite(composite.score), `score NaN/Inf at round ${i}`);
    assert.ok(Number.isFinite(composite.confidence), `confidence NaN/Inf at round ${i}`);
    assert.ok(composite.score >= -1 && composite.score <= 1, `score out of bounds at round ${i}: ${composite.score}`);
    assert.ok(composite.confidence >= 0 && composite.confidence <= 0.95, `confidence out of bounds at round ${i}: ${composite.confidence}`);
  }
});

test('property: composite stays within [-1, 1] for any agent scores', () => {
  let seed = 7;
  const next = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  for (let i = 0; i < 2_000; i++) {
    const results = ['technical', 'sentiment', 'onchain', 'pattern', 'calendar']
      .map((name) => agent(name, next() * 4 - 2, next()));
    const composite = calculateCompositeScore(results);
    assert.ok(composite.score >= -1 && composite.score <= 1);
    assert.ok(composite.confidence >= 0 && composite.confidence <= 0.95);
  }
});

test('availability, errors and retrospective memory do not dilute any aggregate', () => {
  const good = agent('technical', 0.2);
  const expected = calculateCompositeScore([good]);
  for (const data of [{}, { available: false }, { available: true, error: 'failed' },
    { available: true, unavailable_reason: 'failed' }, { available: true, availability: 'unavailable' }]) {
    const bad = { ...agent('sentiment', 0, 0), data };
    assert.deepEqual(calculateCompositeScore([bad, good]), expected);
  }
  assert.deepEqual(calculateCompositeScore([good, agent('memory', 1)]), expected);
  assert.equal(calculateCompositeScore([]).available, false);
  assert.equal(calculateCompositeScore([]).unavailable_reason, 'no_admissible_observations');
  const neutral = calculateCompositeScore([agent('technical', 0)]);
  assert.equal(neutral.available, true);
  assert.equal(neutral.alignment, 1);
  assert.equal(neutral.confidence_kind, 'heuristic_uncalibrated');
});

test('duplicates are excluded as a group irrespective of order', () => {
  const a=agent('technical', 0.8), duplicate=agent('technical', -0.9), b=agent('sentiment', 0.5);
  const expected=calculateCompositeScore([b]);
  for (const rows of [[a,b,duplicate],[duplicate,a,b],[b,duplicate,a],[a,a,b]]) {
    assert.deepEqual(calculateCompositeScore(rows), expected);
  }
});

test('invalid bounds, contradictory signals and weights never vote', () => {
  for (const invalid of [agent('technical', NaN), agent('technical', Infinity),
    agent('technical', 0.5, -0.1), agent('technical', 0.5, 1.1),
    agent('technical', -0.5, 0.8, 'bullish'), agent('technical', 0.99, 1, 'neutral'),
    agent('technical', 0.5, 0.8, 'other' as never)]) {
    assert.equal(calculateCompositeScore([invalid]).available, false);
  }
  for(const weight of [-1, NaN, Infinity, 0]) {
    assert.equal(calculateCompositeScore([agent('technical', 0.5)], { technical: weight }).available, false);
  }
  assert.equal(calculateCompositeScore([agent('technical', 0.5)], {}).available, false);
  const extreme = calculateCompositeScore([agent('technical', 1),agent('sentiment', -1)],
    {technical:Number.MAX_VALUE,sentiment:Number.MAX_VALUE});
  assert.equal(extreme.score, 0);
  assert.ok(Number.isFinite(extreme.confidence));
});
