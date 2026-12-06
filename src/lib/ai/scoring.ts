// =============================================================================
// MIDAS — Scoring Utilities
// Calcul du score composite et normalisation des scores agents
// =============================================================================

import type { AgentResult } from '@/lib/agents/types';

// --- Default Agent Weights ---

const DEFAULT_WEIGHTS: Record<string, number> = {
  technical: 0.30,
  sentiment: 0.15,
  onchain: 0.15,
  pattern: 0.15,
  calendar: 0.10,
  risk: 0.15,
};

/** Shared admission for composite and confluence; legacy metadata is UNKNOWN.
 * Duplicate names are all excluded, including conflicting/invalid copies, so
 * input order cannot select a preferred vote. No fallback weight is invented.
 */
export function admitObservations(results: AgentResult[], weights: Record<string, number> = DEFAULT_WEIGHTS): AgentResult[] {
  const counts = new Map<string, number>();
  for (const r of results) if (r && typeof r.agent_name === 'string') {
    counts.set(r.agent_name, (counts.get(r.agent_name) ?? 0) + 1);
  }
  return results.filter(r => {
    if (!r || r.agent_name === 'risk' || !Object.hasOwn(DEFAULT_WEIGHTS, r.agent_name)
      || counts.get(r.agent_name) !== 1) return false;
    const weight = Object.hasOwn(weights, r.agent_name) ? weights[r.agent_name] : undefined;
    if (typeof weight !== 'number' || !Number.isFinite(weight) || weight <= 0) return false;
    const d = r.data;
    if (!d || d.available !== true || (d.error !== undefined && d.error !== null)
      || (d.unavailable_reason !== undefined && d.unavailable_reason !== null)
      || (d.availability !== undefined && !['available', 'partial'].includes(String(d.availability)))) return false;
    if (!Number.isFinite(r.score) || Math.abs(r.score) > 1 || !Number.isFinite(r.confidence)
      || r.confidence < 0 || r.confidence > 1) return false;
    // Existing neutral band, no new financial threshold or calibration.
    return r.signal === 'neutral' ? Math.abs(r.score) <= 0.15
      : r.signal === 'bullish' ? r.score > 0 : r.signal === 'bearish' && r.score < 0;
  }).sort((a, b) => a.agent_name.localeCompare(b.agent_name));
}

// --- Score Normalization ---

/**
 * Normalise un score brut dans l'intervalle [-1, 1].
 */
export function normalizeScore(raw: number, min = -1, max = 1): number {
  if (!Number.isFinite(raw) || !Number.isFinite(min) || !Number.isFinite(max) || max === min) return 0;
  const clamped = Math.max(min, Math.min(max, raw));
  return (2 * (clamped - min)) / (max - min) - 1;
}

/**
 * Normalise un score de 0 a 1 (positif uniquement).
 */
export function normalizeScorePositive(raw: number, min = 0, max = 1): number {
  if (!Number.isFinite(raw) || !Number.isFinite(min) || !Number.isFinite(max) || max === min) return 0;
  return Math.max(0, Math.min(1, (raw - min) / (max - min)));
}

// --- Composite Score Calculation ---

interface CompositeScoreResult {
  score: number;
  confidence: number;
  signal: 'bullish' | 'bearish' | 'neutral';
  weighted_contributions: Record<string, number>;
  alignment: number;
  available: boolean;
  unavailable_reason: 'no_admissible_observations' | null;
  confidence_kind: 'heuristic_uncalibrated';
}

/**
 * Calcule le score composite a partir des resultats de tous les agents.
 * Utilise les poids fournis ou les poids par defaut.
 */
export function calculateCompositeScore(
  agentResults: AgentResult[],
  weights?: Record<string, number>
): CompositeScoreResult {
  const effectiveWeights = weights ?? DEFAULT_WEIGHTS;

  const admitted = admitObservations(agentResults, effectiveWeights);
  // Scale the arithmetic only, preserving ratios even for very large finite weights.
  const scale = Math.max(...admitted.map(r => effectiveWeights[r.agent_name]), 0);
  let weightedSum = 0;
  let totalWeight = 0;
  let weightedConfidence = 0;
  const contributions: Record<string, number> = {};
  for (const r of admitted) {
    const weight = effectiveWeights[r.agent_name];
    contributions[r.agent_name] = r.score * weight;
    weightedSum += r.score * (weight / scale);
    totalWeight += weight / scale;
    weightedConfidence += r.confidence * (weight / scale);
  }
  const compositeScore = totalWeight > 0 ? weightedSum / totalWeight : 0;
  const compositeConfidence = totalWeight > 0 ? weightedConfidence / totalWeight : 0;
  const counts = ['bullish', 'bearish', 'neutral'].map(signal => admitted.filter(r => r.signal === signal).length);
  const alignment = admitted.length > 0 ? Math.max(...counts) / admitted.length : 0;

  // Determine signal
  let signal: CompositeScoreResult['signal'];
  if (compositeScore > 0.15) {
    signal = 'bullish';
  } else if (compositeScore < -0.15) {
    signal = 'bearish';
  } else {
    signal = 'neutral';
  }

  // Boost confidence if agents are aligned
  const adjustedConfidence = Math.min(0.95, compositeConfidence * (0.7 + alignment * 0.3));

  return {
    score: Math.max(-1, Math.min(1, compositeScore)),
    confidence: adjustedConfidence,
    signal,
    weighted_contributions: contributions,
    alignment,
    available: admitted.length > 0,
    unavailable_reason: admitted.length > 0 ? null : 'no_admissible_observations',
    confidence_kind: 'heuristic_uncalibrated',
  };
}

/**
 * Calcule le score pour une direction specifique (buy ou sell).
 * Retourne un score positif pour la direction, 0 si le signal ne correspond pas.
 */
export function calculateDirectionalScore(
  agentResults: AgentResult[],
  direction: 'buy' | 'sell',
  weights?: Record<string, number>
): number {
  const composite = calculateCompositeScore(agentResults, weights);
  const expectedSignal = direction === 'buy' ? 'bullish' : 'bearish';

  if (composite.signal !== expectedSignal) return 0;

  return Math.abs(composite.score) * composite.confidence;
}
