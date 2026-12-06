// =============================================================================
// MIDAS — Confluence Scoring
// Compte les confluences entre agents et verifie le minimum requis
// =============================================================================

import type { AgentResult, ConfluenceAnalysis } from '@/lib/agents/types';
import { admitObservations } from './scoring';

// --- Constants ---

const MIN_CONFLUENCES_REQUIRED = 4;

const AGENT_CONFLUENCE_WEIGHTS: Record<string, number> = {
  technical: 1.5,
  sentiment: 1.0,
  onchain: 1.0,
  pattern: 1.2,
  calendar: 0.8,
};

// --- Confluence Analysis ---

/**
 * Analyse les confluences entre les resultats des agents.
 * Une confluence est comptee quand un agent donne un signal directionnel
 * (bullish ou bearish) avec une confidence suffisante.
 */
export function analyzeConfluences(
  agentResults: AgentResult[],
  minConfidence = 0.3,
  observationWeights?: Record<string, number>
): ConfluenceAnalysis & { available: boolean; unavailable_reason: string | null; confidence_kind: 'heuristic_uncalibrated' } {
  const points: ConfluenceAnalysis['points'] = [];

  const admitted = Number.isFinite(minConfidence) && minConfidence >= 0 && minConfidence <= 1
    ? admitObservations(agentResults, observationWeights) : [];
  for (const result of admitted) {
    if (result.signal === 'neutral' || result.confidence < minConfidence) continue;
    const weight = AGENT_CONFLUENCE_WEIGHTS[result.agent_name];

    // Adjust weight by confidence
    const adjustedWeight = weight * result.confidence;

    points.push({
      source: result.agent_name,
      signal: result.signal,
      weight: adjustedWeight,
    });
  }

  const totalBullish = points
    .filter((p) => p.signal === 'bullish')
    .reduce((sum, p) => sum + p.weight, 0);

  const totalBearish = points
    .filter((p) => p.signal === 'bearish')
    .reduce((sum, p) => sum + p.weight, 0);

  // Count distinct agents contributing to dominant direction
  const bullishAgents = new Set(points.filter((p) => p.signal === 'bullish').map((p) => p.source));
  const bearishAgents = new Set(points.filter((p) => p.signal === 'bearish').map((p) => p.source));
  const dominantCount = Math.max(bullishAgents.size, bearishAgents.size);

  // Met = enough distinct agents agree on a direction
  const met = dominantCount >= MIN_CONFLUENCES_REQUIRED;

  return {
    available: admitted.length > 0,
    unavailable_reason: admitted.length > 0 ? null : 'no_admissible_observations',
    confidence_kind: 'heuristic_uncalibrated',
    points,
    total_bullish: totalBullish,
    total_bearish: totalBearish,
    min_required: MIN_CONFLUENCES_REQUIRED,
    met,
  };
}

/**
 * Retourne la direction dominante des confluences.
 */
export function getDominantDirection(
  confluence: ConfluenceAnalysis
): 'bullish' | 'bearish' | 'neutral' {
  if (![confluence.total_bullish, confluence.total_bearish].every(v => Number.isFinite(v) && v >= 0)) return 'neutral';
  const diff = confluence.total_bullish - confluence.total_bearish;

  if (diff > 0.5) return 'bullish';
  if (diff < -0.5) return 'bearish';
  return 'neutral';
}

/**
 * Calcule un facteur de multiplicateur de confluence.
 * Plus les agents sont alignes, plus le multiplicateur est haut.
 */
export function getConfluenceMultiplier(confluence: ConfluenceAnalysis): number {
  if (!confluence.met || ![confluence.total_bullish, confluence.total_bearish].every(v => Number.isFinite(v) && v >= 0)) return 0;

  const total = confluence.total_bullish + confluence.total_bearish;
  if (!Number.isFinite(total) || total === 0) return 0;

  const dominant = Math.max(confluence.total_bullish, confluence.total_bearish);
  const ratio = dominant / total;

  // 1.0 = minimum (seulement le minimum requis), 1.5 = forte confluence
  return 0.5 + ratio;
}
