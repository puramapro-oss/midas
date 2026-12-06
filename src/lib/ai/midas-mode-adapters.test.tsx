import { describe, expect, it } from 'vitest';
import { adaptCoordinatorObservation, buildMidasModesView, JEV_GROK_REQUIREMENTS } from './midas-mode-adapters';
import type { CoordinatorDecision } from '../agents/types';

const connected = { state: 'connected' as const, errorCode: null, observedAt: 2000 };
const context = { ownerId: 'owner-a', pair: 'BTC/USDT', inputSha256: 'a'.repeat(64), marketAsOf: 1000, now: 2000, maxAgeMs: 1000 };
const decision = (): CoordinatorDecision => ({ action: 'hold', pair: 'BTC/USDT', composite_score: 0, confidence: 0,
  entry_price: 0, stop_loss: 0, take_profit: 0, position_size_pct: 0, strategy: 'education_only', reasoning: 'private explanation',
  agent_results: [{ agent_name: 'technical', signal: 'bullish', score: 0.2, confidence: 0.5,
    reasoning: '', data: { available: true, private: 'private provider body' }, timestamp: new Date(1500) }],
  risk_reward_ratio: 0, approved_by_shield: false, created_at: 1500,
  analysis_evidence: { availability: 'available', confidence_kind: 'heuristic_uncalibrated', completion_verified: false,
    model_status: 'returned_unverified', price_state: 'not_applicable_education_only', latency: { local_total_ms: 1, provider_ms: null } },
});
const observation = (model = 'existing-coordinator') => adaptCoordinatorObservation({ ownerId: context.ownerId,
  provider: 'synthetic', model, inputSha256: context.inputSha256, marketAsOf: 1000, observedAt: 2000 }, decision());

describe('independent mode adapters', () => {
  it('keeps a detached Date-bearing snapshot, without mutating the existing coordinator', () => {
    const original = decision();
    const metadata = { ...context, provider: 'synthetic', model: 'existing', observedAt: 2000 };
    const value = adaptCoordinatorObservation(metadata, original);
    original.agent_results[0].timestamp.setTime(9000); original.agent_results[0].score = -1; metadata.ownerId = 'foreign';
    expect(value.ownerId).toBe('owner-a');
    expect(value.decision.agent_results[0].timestamp.getTime()).toBe(1500);
    expect(value.decision.agent_results[0].score).toBe(0.2);
  });
  it('does not turn a missing source into sample scores or completed model calls', () => {
    const view = buildMidasModesView(null);
    expect(view.modes).toHaveLength(3);
    for (const mode of view.modes) {
      expect(mode.receipt).toMatchObject({ status: 'unavailable', orderAuthority: false, completionVerified: false, rows: [] });
      expect(mode.market).toBeNull();
    }
    expect(view.modes[2].receipt.reason).toBe('server_observations_not_connected');
  });
  it('routes the existing coordinator receipt and compares only identical market inputs', () => {
    const one = buildMidasModesView(context, [observation()], connected, 'synthetic');
    expect(one.modes[0].receipt.status).toBe('analysis_only');
    expect(one.modes[2].receipt.reason).toBe('multiple_models_required');
    const two = buildMidasModesView(context, [observation(), observation('second-model')], connected, 'synthetic');
    expect(two.modes[2].receipt.rows).toHaveLength(2);
    expect(two.modes[2].market?.asOf).toBe(1000);
    expect(JSON.stringify(two)).not.toContain('private');
    expect(two.orderAuthority).toBe(false);
  });
  it.each(['owner', 'snapshot', 'stale'] as const)('does not expose %s data or stale metadata', kind => {
    const value = observation();
    if (kind === 'owner') value.ownerId = 'foreign';
    if (kind === 'snapshot') value.inputSha256 = 'b'.repeat(64);
    const view = buildMidasModesView(kind === 'stale' ? { ...context, now: 9000 } : context, [value], connected, 'synthetic');
    expect(view.modes[0].receipt.status).toBe('unavailable');
    expect(view.modes[0].market).toBeNull();
    expect(view.modes[0].receipt.rows).toEqual([]);
  });
  it('keeps the unknown Jev method blocked regardless of available model observations', () => {
    const mode = buildMidasModesView(context, [observation(), observation('grok')], connected, 'synthetic').modes[1];
    expect(mode.receipt.reason).toBe('jev_guide_and_grok_contract_required');
    expect(mode.missing).toEqual(JEV_GROK_REQUIREMENTS);
    expect(mode.receipt.rows).toEqual([]);
    expect(Object.isFrozen(JEV_GROK_REQUIREMENTS)).toBe(true);
  });
  it.each([-1, Infinity, NaN, 8_640_000_000_000_001])('does not expose an unrenderable market date %s', time => {
    const view = buildMidasModesView({ ...context, marketAsOf: time, now: time }, []);
    expect(view.modes.every(mode => mode.market === null && mode.receipt.reason === 'invalid_or_stale_context')).toBe(true);
  });
});
