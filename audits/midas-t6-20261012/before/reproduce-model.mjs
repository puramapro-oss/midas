// Controlled local reproduction; exact published PR24 helper, no provider.
import assert from 'node:assert/strict';
import { validateSentiment, validateDecision } from './pr24/src/lib/ai/model-json.ts';
const sentiment = { overall_sentiment: 'bullish', score: .5, confidence: .8, key_themes: [], risk_events: [], reasoning: 'Synthetic observation' };
const decision = { action: 'buy', entry_price: 100, stop_loss: 90, take_profit: 120, position_size_pct: 1, risk_reward_ratio: 2, strategy: 'synthetic', reasoning: 'Simulation only' };
const accepts = (fn, value) => { try { fn(value); return true; } catch { return false; } };
const findings = {
  provenance: 'PR24 e3ae5f817bcd1a5d543f09b7da9691e862fcd42e, Node24, synthetic, no network',
  permissionFieldAccepted: accepts(validateDecision, { ...decision, permission: 'approved', executed: true }),
  sentimentContradictionAccepted: accepts(validateSentiment, { ...sentiment, score: -.8 }),
  holdWithPositionAccepted: accepts(validateDecision, { ...decision, action: 'hold' }),
  claimedRatioSilentlyReplaced: validateDecision({ ...decision, risk_reward_ratio: 999 }).risk_reward_ratio === 2,
};
for (const [key, value] of Object.entries(findings)) if (key !== 'provenance') assert.equal(value, true, key);
console.log(JSON.stringify(findings, null, 2));
