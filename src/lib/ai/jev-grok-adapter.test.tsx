import { expect, it } from 'vitest';
import { prepareJevGrokEvidence } from './jev-grok-adapter';
import { buildMidasModesView } from './midas-mode-adapters';
import type { ModelObservation } from './midas-modes';

const context = { ownerId: 'owner-a', pair: 'BTC/USD', inputSha256: 'a'.repeat(64), marketAsOf: 1000, now: 2000, maxAgeMs: 1000 };
function fixture() {
  const roles = Array.from({ length: 6 }, (_, i) => ({ role: `synthetic-role-${i}`, provider: 'synthetic', model: 'synthetic-model' }));
  const manifest = { version: 'midas.jev-grok-adapter/1', guideSha256: 'b'.repeat(64), guideVersion: 'synthetic-only', roles };
  const slots = roles.map(({ role, provider, model }) => ({ role, observation: {
    ownerId: context.ownerId, provider, model, inputSha256: context.inputSha256, marketAsOf: 1000, observedAt: 2000,
    decision: { action: 'hold', pair: context.pair, composite_score: 1, confidence: 1, entry_price: 0,
      stop_loss: 0, take_profit: 0, position_size_pct: 0, strategy: 'education_only', reasoning: 'private',
      agent_results: [{ agent_name: 'technical', signal: 'neutral', score: 0, confidence: 0.5,
        reasoning: 'private', data: { available: true }, timestamp: new Date(1500) }],
      risk_reward_ratio: 0, approved_by_shield: false, created_at: 1500,
      analysis_evidence: { availability: 'available', confidence_kind: 'heuristic_uncalibrated', completion_verified: false,
        model_status: 'returned_unverified', price_state: 'not_applicable_education_only', latency: { local_total_ms: 1, provider_ms: null } },
    },
  } satisfies ModelObservation }));
  return { manifest, slots };
}

it('adapts six explicitly configured roles without inventing their method or claiming provider execution', () => {
  const { manifest, slots } = fixture();
  const result = prepareJevGrokEvidence(context, manifest, slots.reverse());
  expect(result).toMatchObject({ status: 'evidence_only', methodQualified: false, providerCallsVerified: false, orderAuthority: false });
  expect(result.rows).toHaveLength(6);
  expect(result.rows[0].role).toBe('synthetic-role-0');
  expect(JSON.stringify(result)).not.toMatch(/owner-a|private|entry_price/);
  expect(buildMidasModesView(context, slots.map(item => item.observation)).modes[1].receipt.status).toBe('unavailable');
});

it.each(['owner', 'model', 'snapshot', 'future', 'duplicate', 'missing', 'unavailable'] as const)('rejects %s evidence, without partial results', kind => {
  const { manifest, slots } = fixture();
  if (kind === 'owner') slots[0].observation.ownerId = 'owner-b';
  if (kind === 'model') slots[0].observation.model = 'foreign-model';
  if (kind === 'snapshot') slots[0].observation.inputSha256 = 'c'.repeat(64);
  if (kind === 'future') slots[0].observation.observedAt = 3000;
  if (kind === 'duplicate') slots[1].role = slots[0].role;
  if (kind === 'missing') slots.pop();
  if (kind === 'unavailable') slots[0].observation.decision.agent_results[0].data.available = false;
  expect(prepareJevGrokEvidence(context, manifest, slots)).toMatchObject({ status: 'unavailable', rows: [], orderAuthority: false });
});

it.each(['absent', 'oversized-array', 'duplicate-roles', 'unknown-field', 'bad-hash', 'overlong-model'] as const)('bounds/rejects %s manifests before admission', kind => {
  const { manifest, slots } = fixture();
  if (kind === 'oversized-array') manifest.roles = Array(10000).fill(null);
  if (kind === 'duplicate-roles') manifest.roles[1].role = manifest.roles[0].role;
  if (kind === 'bad-hash') manifest.guideSha256 = 'bad';
  if (kind === 'overlong-model') manifest.roles[0].model = 'a'.repeat(129);
  const value = kind === 'absent' ? null : kind === 'unknown-field' ? { ...manifest, secret: 'private' } : manifest;
  expect(prepareJevGrokEvidence(context, value, slots)).toMatchObject({ status: 'unavailable', rows: [] });
});
