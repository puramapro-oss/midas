import type { AgentResult, CoordinatorDecision } from '../agents/types';
import { analysisReceipt } from './analysis-receipt';
import { calculateCompositeScore } from './scoring';

export type MidasMode = 'autonomous' | 'jev-grok-crypto' | 'multi-ai-comparative';

/** Analysis profiles, not execution permissions. Existing risk/execution kernels
 * remain the only execution boundaries. No provider call is made by this module. */
export const MIDAS_MODES = Object.freeze({
  autonomous: Object.freeze({ label: 'Autonome', engine: 'existing-coordinator', orderAuthority: false }),
  'jev-grok-crypto': Object.freeze({ label: 'Jev + Grok Crypto', engine: null, orderAuthority: false }),
  'multi-ai-comparative': Object.freeze({ label: 'Multi-IA Comparatif', engine: 'existing-analysis-receipt', orderAuthority: false }),
});

/** Must be constructed by the authenticated server from its own observations.
 * inputSha256 identifies the identical bounded market input, not model output. */
export interface ModelObservation {
  ownerId: string;
  provider: string;
  model: string;
  inputSha256: string;
  marketAsOf: number;
  observedAt: number;
  decision: CoordinatorDecision;
}

export interface ModeContext {
  ownerId: string;
  pair: string;
  inputSha256: string;
  marketAsOf: number;
  now: number;
  maxAgeMs: number;
}

const identifier = /^[A-Za-z0-9._:/-]{1,128}$/;

/** Bounded comparable observations. No vote, average or text can authorize an
 * order. Claims of a successful model call remain explicitly unverified. */
export function prepareMidasMode(mode: MidasMode, context: ModeContext, observations: readonly ModelObservation[]) {
  const result = (reason: string | null, rows: readonly {
    provider: string; model: string; score: number; confidence: number; modelStatus: string;
  }[] = []) => ({ version: 'midas.analysis-modes/1' as const, mode,
    status: reason ? 'unavailable' as const : 'analysis_only' as const, reason,
    orderAuthority: false as const, completionVerified: false as const,
    confidenceKind: 'heuristic_uncalibrated' as const, rows,
    scoreRange: rows.length ? Math.max(...rows.map(row => row.score)) - Math.min(...rows.map(row => row.score)) : null });
  if (!Object.hasOwn(MIDAS_MODES, mode)) return result('unknown_mode');
  if (!identifier.test(context.ownerId) || !/^[A-Za-z0-9._:/-]{1,64}$/.test(context.pair) ||
      !/^[a-f0-9]{64}$/.test(context.inputSha256) ||
      ![context.now, context.marketAsOf, context.maxAgeMs].every(Number.isFinite) ||
      context.maxAgeMs <= 0 || context.maxAgeMs > 86_400_000 || context.marketAsOf > context.now ||
      context.now - context.marketAsOf > context.maxAgeMs) return result('invalid_or_stale_context');
  // Six local analysis agents are not evidence of six Grok bots or a Jev method.
  if (mode === 'jev-grok-crypto') return result('jev_guide_and_grok_contract_required');
  if (!Array.isArray(observations) || observations.length < 1 || observations.length > 8) return result('bounded_observations_required');
  const seen = new Set<string>();
  const rows = [];
  for (const observation of observations) {
    if (!observation || !identifier.test(observation.provider) || !identifier.test(observation.model)) return result('invalid_model_identity');
    const identity = JSON.stringify([observation.provider, observation.model]);
    if (seen.has(identity)) return result('duplicate_model');
    seen.add(identity);
    if (observation.ownerId !== context.ownerId) return result('owner_mismatch');
    if (observation.inputSha256 !== context.inputSha256 || observation.marketAsOf !== context.marketAsOf ||
        observation.decision?.pair !== context.pair) return result('incomparable_market_inputs');
    if (!Number.isFinite(observation.observedAt) || observation.observedAt > context.now ||
        observation.observedAt < context.marketAsOf || context.now - observation.observedAt > context.maxAgeMs ||
        !Number.isFinite(observation.decision.created_at) || observation.decision.created_at > observation.observedAt ||
        observation.decision.created_at < context.marketAsOf) return result('invalid_observation_time');
    const decision = observation.decision;
    if (!Array.isArray(decision.agent_results) || decision.agent_results.length > 6 ||
        decision.agent_results.some((agent: AgentResult) => !agent || !agent.data || typeof agent.data !== 'object' ||
          !(agent.timestamp instanceof Date) || !Number.isFinite(agent.timestamp.getTime()) ||
          agent.timestamp.getTime() > observation.observedAt || agent.timestamp.getTime() < context.marketAsOf) ||
        !decision.analysis_evidence?.latency || !Number.isFinite(decision.analysis_evidence.latency.local_total_ms) ||
        decision.analysis_evidence.latency.local_total_ms < 0) return result('invalid_analysis_evidence');
    const receipt = analysisReceipt(decision);
    if (!receipt.available || receipt.model_status !== 'returned_unverified') return result('analysis_unavailable');
    // Recompute from admitted agents rather than trust the model's score/action.
    const score = calculateCompositeScore(decision.agent_results);
    if (!score.available) return result('analysis_unavailable');
    rows.push({ provider: observation.provider, model: observation.model,
      score: score.score, confidence: score.confidence, modelStatus: receipt.model_status });
  }
  if (mode === 'autonomous' && rows.length !== 1) return result('single_coordinator_required');
  if (mode === 'multi-ai-comparative' && rows.length < 2) return result('multiple_models_required');
  rows.sort((a, b) => `${a.provider}/${a.model}`.localeCompare(`${b.provider}/${b.model}`));
  return result(null, rows);
}
