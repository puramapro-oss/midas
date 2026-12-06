// =============================================================================
// MIDAS — Macro Agent
// Données macro-économiques : FRED (US), Fear & Greed crypto, dollar index proxy.
// API gratuite sans clé : alternative.me/fng + FRED open CSV (fredgraph).
// =============================================================================

import type { AgentResult } from './types';
import { observationTime } from './onchain-agent-signals';

interface FearGreedResponse {
  data: { value: string; value_classification: string; timestamp: string }[];
}

async function fetchFearGreed(): Promise<{ value: number; label: string; observed_at: string } | null> {
  try {
    const res = await fetch('https://api.alternative.me/fng/?limit=1', {
      next: { revalidate: 300 },
    });
    if (!res.ok) return null;
    const j = (await res.json()) as FearGreedResponse;
    if (!Array.isArray(j.data) || j.data.length !== 1) return null;
    const item = j.data[0];
    if (!item || typeof item.value !== 'string' || !/^\d+(?:\.\d+)?$/.test(item.value)) return null;
    const value = Number(item.value);
    const observed = observationTime(item.timestamp);
    if (!Number.isFinite(value) || value < 0 || value > 100 || observed === null || typeof item.value_classification !== 'string') return null;
    return { value, label: item.value_classification, observed_at: new Date(observed).toISOString() };
  } catch {
    return null;
  }
}

/**
 * Lit la dernière valeur d'une série FRED via le CSV public (pas de clé requise).
 * Series IDs typiques : DGS10 (10Y treasury), CPIAUCSL (inflation), DXY proxy.
 */
async function fetchFredSeries(seriesId: string): Promise<{ value: number; observed_at: string } | null> {
  try {
    const url = `https://fred.stlouisfed.org/graph/fredgraph.csv?id=${seriesId}`;
    const res = await fetch(url, { next: { revalidate: 3600 } });
    if (!res.ok) return null;
    const text = await res.text();
    const lines = text.trim().split('\n');
    if (lines[0]?.trim() !== `DATE,${seriesId}` && lines[0]?.trim() !== `observation_date,${seriesId}`) return null;
    let previous = 0;
    let latest: { value: number; observed_at: string } | null = null;
    for (const line of lines.slice(1)) {
      const parts = line.trim().split(',');
      if (parts.length !== 2) return null;
      const observed = observationTime(parts[0]);
      if (observed === null || observed <= previous) return null;
      previous = observed;
      if (parts[1] === '.') continue; // FRED explicitly marks missing observations.
      if (!/^[+-]?\d+(?:\.\d+)?$/.test(parts[1])) return null;
      const value = Number(parts[1]);
      if (!Number.isFinite(value)) return null;
      latest = { value, observed_at: new Date(observed).toISOString() };
    }
    return latest;
  } catch {
    return null;
  }
}

/**
 * Analyse macro globale. Retourne un signal directionnel pour la pair.
 * Heuristique :
 * - Fear & Greed extrême (<20) → bullish (capitulation = opportunité)
 * - Fear & Greed extrême (>80) → bearish (greed = risque)
 * - Taux 10Y > 4.5% et inflation forte → bearish risk-on
 */
export async function analyzeMacro(pair: string): Promise<AgentResult> {
  const startMs = Date.now();
  const [fng, treasury] = await Promise.all([
    fetchFearGreed(),
    fetchFredSeries('DGS10'),
  ]);

  const dgs10 = treasury?.value ?? null;
  let score = 0;
  let signal: 'bullish' | 'bearish' | 'neutral' = 'neutral';
  let confidence = 0.5;
  const reasons: string[] = [];

  if (fng) {
    if (fng.value < 20) {
      score += 0.4;
      reasons.push(`Fear & Greed ${fng.value} (${fng.label}) — capitulation, signal contrarian bullish`);
      confidence += 0.15;
    } else if (fng.value > 80) {
      score -= 0.4;
      reasons.push(`Fear & Greed ${fng.value} (${fng.label}) — euphorie, signal contrarian bearish`);
      confidence += 0.15;
    } else if (fng.value < 40) {
      score += 0.15;
      reasons.push(`Fear & Greed ${fng.value} (${fng.label}) — sentiment prudent`);
    } else if (fng.value > 60) {
      score -= 0.15;
      reasons.push(`Fear & Greed ${fng.value} (${fng.label}) — sentiment positif`);
    } else {
      reasons.push(`Fear & Greed ${fng.value} (${fng.label}) — neutre`);
    }
  } else {
    reasons.push('Fear & Greed indisponible');
  }

  if (dgs10 !== null) {
    if (dgs10 > 4.5) {
      score -= 0.2;
      reasons.push(`Taux 10Y US ${dgs10.toFixed(2)}% — pression risk-off`);
      confidence += 0.1;
    } else if (dgs10 < 3) {
      score += 0.15;
      reasons.push(`Taux 10Y US ${dgs10.toFixed(2)}% — environnement risk-on`);
      confidence += 0.1;
    } else {
      reasons.push(`Taux 10Y US ${dgs10.toFixed(2)}% — neutre`);
    }
  } else {
    reasons.push('Taux 10Y US indisponibles');
  }

  // Decrease confidence when data sources are unavailable
  if (!fng && dgs10 === null) {
    confidence = 0; // Absence is not neutral evidence.
  } else if (!fng || dgs10 === null) {
    confidence = Math.max(0.4, confidence - 0.1); // One source failed
  }

  if (score > 0.15) signal = 'bullish';
  else if (score < -0.15) signal = 'bearish';

  confidence = Math.min(0.95, confidence);

  const result: AgentResult = {
    agent_name: 'macro',
    signal,
    score: Math.max(-1, Math.min(1, score)),
    confidence,
    reasoning: reasons.join(' • '),
    data: {
      symbol: pair,
      available: !!(fng || treasury),
      availability: fng && treasury ? 'available' : fng || treasury ? 'partial' : 'unavailable',
      unavailable_reason: fng || treasury ? null : 'no_valid_source_observation',
      confidence_kind: 'heuristic_uncalibrated',
      sources: [
        { source: 'https://api.alternative.me/fng/?limit=1', available: !!fng, observed_at: fng?.observed_at ?? null, freshness: 'unknown' },
        { source: 'https://fred.stlouisfed.org/graph/fredgraph.csv?id=DGS10', available: !!treasury, observed_at: treasury?.observed_at ?? null, freshness: 'unknown' },
      ],
      fear_greed: fng?.value ?? null,
      fear_greed_label: fng?.label ?? null,
      dgs10: dgs10 ?? null,
      duration_ms: Date.now() - startMs,
    },
    timestamp: new Date(),
  };

  return result;
}
