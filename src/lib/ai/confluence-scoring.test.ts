import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeConfluences, getDominantDirection, getConfluenceMultiplier } from './confluence-scoring.ts';
import type { AgentResult } from '@/lib/agents/types';

function agent(name: string, signal: AgentResult['signal'] = 'bullish', confidence = 0.8): AgentResult {
  return { agent_name: name, signal, score: signal === 'bullish' ? 0.5 : signal === 'bearish' ? -0.5 : 0, confidence, reasoning: 'test', data: { available: true }, timestamp: new Date() };
}

test('four distinct directional agents are required to reach quorum', () => {
  const three = analyzeConfluences([agent('technical'), agent('sentiment'), agent('onchain')]);
  assert.equal(three.met, false);
  assert.equal(three.min_required, 4);
  const four = analyzeConfluences([
    agent('technical'), agent('sentiment'), agent('onchain'), agent('pattern'),
  ]);
  assert.equal(four.met, true);
});

test('low-confidence agents do not count toward the quorum', () => {
  const weak = analyzeConfluences([
    agent('technical', 'bullish', 0.2), agent('sentiment', 'bullish', 0.1),
    agent('onchain', 'bullish', 0.29), agent('pattern', 'bullish', 0.3),
  ]);
  assert.equal(weak.met, false); // only pattern clears the 0.3 floor
});

test('the risk agent is never a confluence source', () => {
  const withRisk = analyzeConfluences([
    agent('technical'), agent('sentiment'), agent('onchain'), agent('risk'),
  ]);
  assert.equal(withRisk.met, false);
});

test('dominant direction requires a clear margin between camps', () => {
  const bullHeavy = analyzeConfluences([
    agent('technical'), agent('sentiment', 'bullish', 1), agent('onchain', 'bullish', 1), agent('pattern', 'bullish', 1),
    agent('calendar', 'bearish', 0.31),
  ]);
  assert.equal(getDominantDirection(bullHeavy), 'bullish');
  const balanced = analyzeConfluences([
    agent('technical', 'bullish', 1), agent('sentiment', 'bearish', 1),
  ]);
  assert.equal(getDominantDirection(balanced), 'neutral');
});

test('the confluence multiplier only rewards met quorums and stays in (0.5, 1.5]', () => {
  const unmet = analyzeConfluences([agent('technical')]);
  assert.equal(getConfluenceMultiplier(unmet), 0);
  const split = analyzeConfluences([
    agent('technical', 'bullish', 1), agent('sentiment', 'bullish', 1),
    agent('onchain', 'bullish', 1), agent('pattern', 'bullish', 1),
    agent('calendar', 'bearish', 1),
  ]);
  const m = getConfluenceMultiplier(split);
  assert.ok(m > 0.5 && m <= 1.5);
});

test('confluence weights favour technical agreement over calendar agreement', () => {
  const tech = analyzeConfluences([agent('technical', 'bullish', 1)]);
  const cal = analyzeConfluences([agent('calendar', 'bullish', 1)]);
  assert.ok(tech.total_bullish > cal.total_bullish); // 1.5 vs 0.8 base weights
});

test('unavailable, memory, unknown, NaN and contradictory votes never meet quorum', () => {
  const names=['technical','sentiment','onchain','pattern'];
  for(const change of [
    (r: AgentResult)=>({...r,data:{available:false}}),
    (r: AgentResult)=>({...r,data:{}}),
    (r: AgentResult)=>({...r,confidence:NaN}),
    (r: AgentResult)=>({...r,confidence:Infinity}),
    (r: AgentResult)=>({...r,score:-0.5}),
    (r: AgentResult)=>({...r,agent_name:'unknown_'+r.agent_name}),
  ]) {
    const result=analyzeConfluences(names.map(n=>change(agent(n))));
    assert.equal(result.met,false); assert.deepEqual(result.points,[]);
    assert.equal(result.available,false);
  }
  assert.deepEqual(analyzeConfluences([agent('memory')]).points,[]);
});

test('duplicate names never inflate confluence totals and permutations agree', () => {
  const a=agent('technical'), b=agent('sentiment');
  assert.deepEqual(analyzeConfluences([a,a,b]),analyzeConfluences([b]));
  assert.deepEqual(analyzeConfluences([b,a,a]),analyzeConfluences([b]));
});

test('neutral observation is available without directional quorum; thresholds remain bounded', () => {
  const result=analyzeConfluences([agent('technical','neutral')]);
  assert.equal(result.available,true); assert.equal(result.met,false);
  assert.equal(result.confidence_kind,'heuristic_uncalibrated');
  for(const floor of [NaN,Infinity,-1,1.1]) assert.equal(analyzeConfluences([agent('technical')],floor).met,false);
  const bad={...analyzeConfluences([]),met:true,total_bullish:NaN};
  assert.equal(getConfluenceMultiplier(bad),0);
  assert.equal(getDominantDirection(bad),'neutral');
});


test('confluence: custom observation weight admission matches composite, without changing confluence weights', async () => {
  const { calculateCompositeScore } = await import('./scoring');
  const results = ['technical','sentiment','onchain','pattern'].map(agent_name => ({agent_name,signal:'bullish' as const,score:.8,confidence:.8,reasoning:'fixture',data:{available:true},timestamp:new Date()}));
  const weights = { technical:.3,sentiment:.15,onchain:.15,pattern:NaN };
  const composite = calculateCompositeScore(results, weights);
  const confluence = analyzeConfluences(results, .3, weights);
  assert.deepEqual(confluence.points.map(p => p.source).sort(),Object.keys(composite.weighted_contributions).sort());
  assert.equal(confluence.met,false);
});
