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
  whaleNet: number,
  whaleCount: number,
  tvl: { trend: 'bullish' | 'bearish' | 'neutral'; change7d: number },
  ethActivity: 'low' | 'medium' | 'high',
): OnChainSignal[] {
  const signals: OnChainSignal[] = [];

  // Funding rate (brief : >0.001 = danger, <-0.0005 = opportunité)
  if (futures.fundingRate) {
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
  if (futures.openInterest && futures.ticker24h) {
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
  if (futures.topLongShortRatio) {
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
  if (futures.globalRatio) {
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
  if (whaleCount > 0) {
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
  if (tvl.change7d > 20) {
    signals.push({
      name: 'tvl_explosion',
      signal: 'bullish',
      weight: 0.12,
      description: `TVL DeFi +${tvl.change7d.toFixed(1)}% sur 7j — adoption forte`,
    });
  } else if (tvl.change7d < -20) {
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
