// =============================================================================
// MIDAS — DeFi Agent
// DefiLlama public API : TVL globale, stablecoins flows, top protocoles.
// Détecte si le capital flow est risk-on (TVL ↑) ou risk-off (stablecoins ↑).
// =============================================================================

import type { AgentResult } from './types';
import { sevenDayChange } from './onchain-agent-signals';

type DatedChange = NonNullable<ReturnType<typeof sevenDayChange>>;
async function fetchGlobalTvlChart(): Promise<DatedChange | null> {
  try {
    const res = await fetch('https://api.llama.fi/v2/historicalChainTvl', { next: { revalidate: 600 } });
    if (!res.ok) return null;
    return sevenDayChange(await res.json(), row => {
      if (row.tvl !== undefined && row.totalLiquidityUSD !== undefined && row.tvl !== row.totalLiquidityUSD) return null;
      return row.tvl ?? row.totalLiquidityUSD;
    });
  } catch { return null; }
}

async function fetchStablecoinsFlow(): Promise<DatedChange | null> {
  try {
    const res = await fetch('https://stablecoins.llama.fi/stablecoincharts/all?stablecoin=1', { next: { revalidate: 600 } });
    if (!res.ok) return null;
    return sevenDayChange(await res.json(), row => {
      const amounts = row.totalCirculatingUSD;
      return amounts && typeof amounts === 'object' ? (amounts as Record<string, unknown>).peggedUSD : null;
    });
  } catch { return null; }
}

/**
 * Analyse DeFi : flow capital + stablecoins.
 * - TVL ↑ + stablecoins ↑ → bullish (capital qui arrive)
 * - TVL ↓ + stablecoins ↓ → bearish (capital qui sort)
 */
export async function analyzeDefi(pair: string): Promise<AgentResult> {
  const startMs = Date.now();
  const [chart, stablecoins] = await Promise.all([
    fetchGlobalTvlChart(),
    fetchStablecoinsFlow(),
  ]);

  let score = 0;
  let signal: 'bullish' | 'bearish' | 'neutral' = 'neutral';
  let confidence = 0.5;
  const reasons: string[] = [];

  let tvlDeltaPct: number | null = null;
  if (chart) {
    tvlDeltaPct = chart.delta_pct;
      if (tvlDeltaPct > 5) {
        score += 0.35;
        confidence += 0.15;
        reasons.push(`TVL DeFi +${tvlDeltaPct.toFixed(1)}% sur 7j — capital affluent`);
      } else if (tvlDeltaPct < -5) {
        score -= 0.35;
        confidence += 0.15;
        reasons.push(`TVL DeFi ${tvlDeltaPct.toFixed(1)}% sur 7j — capital qui fuit`);
      } else {
        reasons.push(`TVL DeFi ${tvlDeltaPct >= 0 ? '+' : ''}${tvlDeltaPct.toFixed(1)}% sur 7j — stable`);
      }
  } else {
    reasons.push('Données TVL DeFi indisponibles');
  }

  let stableDelta: number | null = null;
  if (stablecoins) {
    stableDelta = stablecoins.delta_pct;
    if (stableDelta > 1) {
      score += 0.2;
      reasons.push(`Stablecoins +${stableDelta.toFixed(2)}% sur 7j — pression acheteuse à venir`);
      confidence += 0.1;
    } else if (stableDelta < -1) {
      score -= 0.2;
      reasons.push(`Stablecoins ${stableDelta.toFixed(2)}% sur 7j — sortie de liquidité`);
      confidence += 0.1;
    } else {
      reasons.push(`Stablecoins ${stableDelta >= 0 ? '+' : ''}${stableDelta.toFixed(2)}% sur 7j — neutre`);
    }
  } else {
    reasons.push('Données stablecoins indisponibles');
  }

  // Decrease confidence when data sources are unavailable
  if (!chart && !stablecoins) {
    confidence = 0; // Absence is not neutral evidence.
  } else if (!chart || !stablecoins) {
    confidence = Math.max(0.4, confidence - 0.1); // One source failed
  }

  if (score > 0.15) signal = 'bullish';
  else if (score < -0.15) signal = 'bearish';

  confidence = Math.min(0.95, confidence);

  const result: AgentResult = {
    agent_name: 'defi',
    signal,
    score: Math.max(-1, Math.min(1, score)),
    confidence,
    reasoning: reasons.join(' • '),
    data: {
      symbol: pair,
      available: !!(chart || stablecoins),
      availability: chart && stablecoins ? 'available' : chart || stablecoins ? 'partial' : 'unavailable',
      unavailable_reason: chart || stablecoins ? null : 'no_valid_source_observation',
      confidence_kind: 'heuristic_uncalibrated',
      sources: [
        { source: 'https://api.llama.fi/v2/historicalChainTvl', available: !!chart, observed_at: chart?.observed_at ?? null, period_start: chart?.period_start ?? null, freshness: 'unknown' },
        { source: 'https://stablecoins.llama.fi/stablecoincharts/all?stablecoin=1', available: !!stablecoins, observed_at: stablecoins?.observed_at ?? null, period_start: stablecoins?.period_start ?? null, freshness: 'unknown' },
      ],
      tvl_delta_pct: tvlDeltaPct,
      stablecoins_delta_pct: stableDelta,
      duration_ms: Date.now() - startMs,
    },
    timestamp: new Date(),
  };

  return result;
}
