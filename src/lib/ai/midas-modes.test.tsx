import { describe, expect, it } from 'vitest';
import { MIDAS_MODES, prepareMidasMode, type ModelObservation } from './midas-modes';

const context = { ownerId: 'owner-a', pair: 'BTC/USDT', inputSha256: 'a'.repeat(64), marketAsOf: 1000, now: 2000, maxAgeMs: 1000 };
function observation(model = 'model-a'): ModelObservation {
  return { ownerId: 'owner-a', provider: 'synthetic', model, inputSha256: context.inputSha256,
    marketAsOf: 1000, observedAt: 2000,
    decision: { action: 'hold', pair: 'BTC/USDT', composite_score: 1, confidence: 1, entry_price: 0,
      stop_loss: 0, take_profit: 0, position_size_pct: 0, strategy: 'education_only', reasoning: '',
      agent_results: [{ agent_name: 'technical', signal: 'bullish', score: 0.3, confidence: 0.5,
        reasoning: '', data: { available: true }, timestamp: new Date(1500) }],
      risk_reward_ratio: 0, approved_by_shield: false, created_at: 1500,
      analysis_evidence: { availability: 'available', confidence_kind: 'heuristic_uncalibrated', completion_verified: false,
        model_status: 'returned_unverified', price_state: 'not_applicable_education_only', latency: { local_total_ms: 2, provider_ms: null } } } };
}

describe('prepared MIDAS modes reuse admitted analysis without execution authority', () => {
  it('prepares all three profiles and leaves the undocumented Jev method unavailable', () => {
    expect(Object.keys(MIDAS_MODES)).toHaveLength(3);
    expect(Object.isFrozen(MIDAS_MODES.autonomous)).toBe(true);
    expect(prepareMidasMode('jev-grok-crypto', context, [])).toMatchObject({ status: 'unavailable',
      reason: 'jev_guide_and_grok_contract_required', orderAuthority: false });
  });
  it('recomputes the existing composite rather than trust a model score or action', () => {
    const value = observation(); value.decision.action = 'buy'; value.decision.entry_price = 999;
    const result = prepareMidasMode('autonomous', context, [value]);
    expect(result).toMatchObject({ status: 'analysis_only', orderAuthority: false, completionVerified: false });
    expect(result.rows[0]).toMatchObject({ score: 0.3, confidence: 0.5 });
    expect(JSON.stringify(result)).not.toContain('999');
  });
  it('compares identical inputs in stable model order, without profit ranking or voting', () => {
    const a = observation(), b = observation('model-b'); b.decision.agent_results[0].score = -0.3; b.decision.agent_results[0].signal = 'bearish';
    const x = prepareMidasMode('multi-ai-comparative', context, [b, a]);
    expect(x).toEqual(prepareMidasMode('multi-ai-comparative', context, [a, b]));
    expect(x.scoreRange).toBe(0.6); expect(x.orderAuthority).toBe(false);
  });
  it.each([
    [{ ownerId: 'owner-b' }, 'owner_mismatch'], [{ inputSha256: 'b'.repeat(64) }, 'incomparable_market_inputs'],
    [{ marketAsOf: 999 }, 'incomparable_market_inputs'], [{ observedAt: 2001 }, 'invalid_observation_time'],
    [{ observedAt: NaN }, 'invalid_observation_time'],
  ])('refuses incompatible or foreign observation %j', (change, reason) => {
    expect(prepareMidasMode('autonomous', context, [{ ...observation(), ...change }]).reason).toBe(reason);
  });
  it.each([{ now: 3001 }, { marketAsOf: 2001 }, { maxAgeMs: Infinity }, { maxAgeMs: 0 }, { inputSha256: '' }])('refuses invalid/stale context %j', change => {
    expect(prepareMidasMode('autonomous', { ...context, ...change }, [observation()]).reason).toBe('invalid_or_stale_context');
  });
  it('never claims a comparison from a single model or duplicate model identity', () => {
    expect(prepareMidasMode('multi-ai-comparative', context, [observation()]).reason).toBe('multiple_models_required');
    expect(prepareMidasMode('multi-ai-comparative', context, [observation(), observation()]).reason).toBe('duplicate_model');
    expect(prepareMidasMode('autonomous', context, [observation(), observation('b')]).reason).toBe('single_coordinator_required');
    expect(prepareMidasMode('autonomous', context, Array.from({ length: 9 }, () => observation())).reason).toBe('bounded_observations_required');
  });
  it.each(['unavailable', 'future', 'malformed', 'nonfinite'] as const)('refuses %s agent evidence', kind => {
    const value = observation();
    if (kind === 'unavailable') value.decision.agent_results[0].data.available = false;
    if (kind === 'future') value.decision.agent_results[0].timestamp = new Date(2001);
    if (kind === 'malformed') value.decision.agent_results[0].data = undefined as never;
    if (kind === 'nonfinite') value.decision.agent_results[0].score = Infinity;
    expect(prepareMidasMode('autonomous', context, [value]).status).toBe('unavailable');
  });
  it('does not expose prompts, source bodies or provider credentials in receipts', () => {
    const value = observation(); value.decision.reasoning = 'private text'; value.decision.agent_results[0].data.private = 'private source';
    expect(JSON.stringify(prepareMidasMode('autonomous', context, [value]))).not.toContain('private');
  });
});
