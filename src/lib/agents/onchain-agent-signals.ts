// =============================================================================
// MIDAS — On-Chain Agent — Signal Builders
// Extrait de onchain-agent.ts (limite max-lines) : construction des signaux
// pondérés à partir des sources futures/whales/TVL/gas déjà résolues.
// =============================================================================

import type { BinanceAdvancedData } from '@/lib/exchange/binance-advanced';

export interface OnChainSignal {
  name: string;
  signal: 'bullish' | 'bearish' | 'neutral';
  weight: number;
  description: string;
}

export function buildSignals(
  futures: BinanceAdvancedData,
  whaleNet: number | null,
  whaleCount: number | null,
  tvl: { trend: 'bullish' | 'bearish' | 'neutral'; change7d: number } | null,
  ethActivity: 'low' | 'medium' | 'high' | null,
): OnChainSignal[] {
  const signals: OnChainSignal[] = [];

  // Funding rate (brief : >0.001 = danger, <-0.0005 = opportunité)
  if (futures.fundingRate && Number.isFinite(futures.fundingRate.fundingRate)) {
    const fr = futures.fundingRate.fundingRate;
    if (fr > 0.001) {
      signals.push({
        name: 'funding_extreme_long',
        signal: 'bearish',
        weight: 0.20,
        description: `Funding rate +${(fr * 100).toFixed(3)}% — marché trop bullish, danger de squeeze`,
      });
    } else if (fr < -0.0005) {
      signals.push({
        name: 'funding_extreme_short',
        signal: 'bullish',
        weight: 0.20,
        description: `Funding rate ${(fr * 100).toFixed(3)}% — opportunité contrarian`,
      });
    }
  }

  // Open Interest signal (qualité de tendance)
  if (futures.openInterest && futures.ticker24h && Number.isFinite(futures.openInterest.openInterest) && Number.isFinite(futures.ticker24h.priceChangePercent)) {
    const priceChange = futures.ticker24h.priceChangePercent;
    if (priceChange > 1 && futures.openInterest.openInterest > 0) {
      signals.push({
        name: 'oi_price_alignment',
        signal: 'bullish',
        weight: 0.10,
        description: `OI + prix montent ensemble — tendance saine (+${priceChange.toFixed(1)}%)`,
      });
    } else if (priceChange < -1 && futures.openInterest.openInterest > 0) {
      signals.push({
        name: 'oi_price_divergence',
        signal: 'bullish',
        weight: 0.10,
        description: `OI monte avec prix qui baisse — short squeeze potentiel`,
      });
    }
  }

  // Long/Short ratio top traders (suiveur de smart money)
  if (futures.topLongShortRatio && Number.isFinite(futures.topLongShortRatio.longAccount) && futures.topLongShortRatio.longAccount >= 0 && futures.topLongShortRatio.longAccount <= 1) {
    const longPct = futures.topLongShortRatio.longAccount;
    if (longPct > 0.65) {
      signals.push({
        name: 'top_traders_long',
        signal: 'bullish',
        weight: 0.10,
        description: `${(longPct * 100).toFixed(0)}% des top traders long`,
      });
    } else if (longPct < 0.35) {
      signals.push({
        name: 'top_traders_short',
        signal: 'bearish',
        weight: 0.10,
        description: `${((1 - longPct) * 100).toFixed(0)}% des top traders short`,
      });
    }
  }

  // Global retail (contrarian)
  if (futures.globalRatio && Number.isFinite(futures.globalRatio.longAccount) && futures.globalRatio.longAccount >= 0 && futures.globalRatio.longAccount <= 1) {
    const retailLong = futures.globalRatio.longAccount;
    if (retailLong > 0.7) {
      signals.push({
        name: 'retail_overlong',
        signal: 'bearish',
        weight: 0.08,
        description: 'Retail massivement long — contrarian bearish',
      });
    } else if (retailLong < 0.3) {
      signals.push({
        name: 'retail_overshort',
        signal: 'bullish',
        weight: 0.08,
        description: 'Retail massivement short — contrarian bullish',
      });
    }
  }

  // Whales (>100K$ par trade)
  if (whaleCount !== null && Number.isInteger(whaleCount) && whaleCount > 0 && whaleNet !== null && Number.isFinite(whaleNet)) {
    if (whaleNet > 0) {
      signals.push({
        name: 'whale_accumulation',
        signal: 'bullish',
        weight: 0.15,
        description: `${whaleCount} whales — accumulation nette $${whaleNet.toLocaleString()}`,
      });
    } else if (whaleNet < 0) {
      signals.push({
        name: 'whale_distribution',
        signal: 'bearish',
        weight: 0.15,
        description: `${whaleCount} whales — distribution nette $${Math.abs(whaleNet).toLocaleString()}`,
      });
    }
  }

  // TVL DeFi
  if (tvl && Number.isFinite(tvl.change7d) && tvl.change7d > 20) {
    signals.push({
      name: 'tvl_explosion',
      signal: 'bullish',
      weight: 0.12,
      description: `TVL DeFi +${tvl.change7d.toFixed(1)}% sur 7j — adoption forte`,
    });
  } else if (tvl && Number.isFinite(tvl.change7d) && tvl.change7d < -20) {
    signals.push({
      name: 'tvl_drain',
      signal: 'bearish',
      weight: 0.12,
      description: `TVL DeFi ${tvl.change7d.toFixed(1)}% sur 7j — exit massif`,
    });
  }

  // Ethereum gas (proxy d'activité)
  if (ethActivity === 'high') {
    signals.push({
      name: 'eth_high_activity',
      signal: 'bullish',
      weight: 0.05,
      description: 'Gas Ethereum élevé — forte activité on-chain',
    });
  }

  return signals;
}

/** Source dates only: never substitute collection/result creation time. */
export function observationTime(value: unknown, now = Date.now()): number | null {
  let time: number;
  if (typeof value === 'number' || (typeof value === 'string' && /^\d+(?:\.\d+)?$/.test(value))) {
    // Public source timestamps use seconds, or milliseconds for Binance.
    const numeric = Number(value);
    time = numeric < 1e12 ? numeric * 1000 : numeric;
  } else if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z)?$/.test(value)) {
    time = Date.parse(value);
    if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== value.slice(0, 10)) return null;
  } else return null;
  return Number.isFinite(time) && time > 0 && time <= now ? time : null;
}

/** Strict chronology and actual seven-day endpoints, not array positions. */
export function sevenDayChange(
  input: unknown,
  amount: (point: Record<string, unknown>) => unknown,
): { delta_pct: number; observed_at: string; period_start: string; last: number } | null {
  if (!Array.isArray(input) || input.length < 2) return null;
  const points: Array<{ time: number; value: number }> = [];
  for (const row of input) {
    if (!row || typeof row !== 'object' || Array.isArray(row)) return null;
    const time = observationTime(row.date);
    const value = amount(row);
    if (time === null || (points.length && time <= points[points.length - 1].time) ||
        typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
    points.push({ time, value });
  }
  const day = 86400000;
  const now = Date.now();
  let last = points[points.length - 1];
  if (now - last.time > 36 * 3600000) return null;
  let first = points.find(p => p.time === last.time - 7 * day);
  // DeFiLlama appends a current intraday point to its daily history. If it has
  // no exact seven-day counterpart, compare the most recent UTC daily pair.
  // Never approximate timestamps, substitute an older window or use the tail's
  // value with a daily baseline: the returned dates identify the actual pair.
  if (!first && last.time % day !== 0) {
    const daily = points.findLast(p => p.time % day === 0 && last.time - p.time < day);
    if (!daily || now - daily.time > 36 * 3600000) return null;
    last = daily;
    first = points.find(p => p.time === last.time - 7 * day);
  }
  if (!first || first.value <= 0) return null;
  const delta = ((last.value - first.value) / first.value) * 100;
  if (!Number.isFinite(delta)) return null;
  return { delta_pct: delta, last: last.value, observed_at: new Date(last.time).toISOString(), period_start: new Date(first.time).toISOString() };
}
