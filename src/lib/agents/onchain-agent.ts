// =============================================================================
// MIDAS — On-Chain Analysis Agent
// Sources: Binance Futures (OI, funding, long/short, whales), DefiLlama (TVL),
//          Etherscan (gas oracle, ETH price), Dune (queries) — conforme brief.
// Whales > 100K$, liquidations cascade, funding extreme, TVL momentum.
// =============================================================================

import type { AgentResult } from '@/lib/agents/types';
import { getAdvancedData, analyzeFuturesSentiment, type BinanceAdvancedData } from '@/lib/exchange/binance-advanced';
import { getTVL, analyzeTVLTrend } from '@/lib/data/defillama';
import { fetchEthPrice, fetchGasOracle } from '@/lib/data/etherscan';
import { fetchWhaleTrades } from '@/lib/data/binance';
import { buildSignals, type OnChainSignal } from '@/lib/agents/onchain-agent-signals';

interface OnChainData {
  futures: {
    openInterest: number | null;
    fundingRate: number | null;
    topLongShortRatio: number | null;
    globalLongShortRatio: number | null;
    sentiment: { signal: string; confidence: number; reasons: string[] };
  };
  whales: {
    count: number;
    buy_volume_usd: number;
    sell_volume_usd: number;
    net_flow_usd: number;
  };
  defi: {
    tvl_change_7d_pct: number;
    tvl_trend: 'bullish' | 'bearish' | 'neutral';
    protocol_name: string | null;
  };
  ethereum: {
    eth_price_usd: number | null;
    gas_gwei: number | null;
    activity_level: 'low' | 'medium' | 'high';
  };
  signals: OnChainSignal[];
}

const TVL_PROTOCOL_MAP: Record<string, string> = {
  ETH: 'lido',
  BTC: 'wbtc',
  SOL: 'jito-liquid-staking',
  AVAX: 'benqi-lending',
  MATIC: 'aave-v3',
  ARB: 'gmx',
  OP: 'velodrome',
};

function extractCoinSymbol(pair: string): string {
  const slash = pair.indexOf('/');
  return slash > 0 ? pair.substring(0, slash) : pair;
}

function pairToBinanceSymbol(pair: string): string {
  return pair.replace('/', '').toUpperCase();
}

function classifyGas(gwei: number): 'low' | 'medium' | 'high' {
  if (gwei < 20) return 'low';
  if (gwei < 60) return 'medium';
  return 'high';
}

export async function analyzeOnChain(pair: string): Promise<AgentResult> {
  // Wrapper try/catch pour fail-closed : si l'agregation des sources throw
  // (forme de donnee inattendue, etc.), retourner neutral au lieu de propager
  // l'erreur au coordinateur (Promise.all crash le batch entier sinon).
  try {
  const symbol = extractCoinSymbol(pair);
  const binanceSymbol = pairToBinanceSymbol(pair);

  // 4 sources en parallèle (résilient)
  const [futuresRes, whalesRes, tvlRes, ethPriceRes, gasRes] = await Promise.allSettled([
    getAdvancedData(pair),
    fetchWhaleTrades(binanceSymbol, 100_000),
    (async () => {
      const protocolSlug = TVL_PROTOCOL_MAP[symbol.toUpperCase()];
      if (!protocolSlug) return null;
      return getTVL(protocolSlug);
    })(),
    fetchEthPrice(),
    fetchGasOracle(),
  ]);

  // Futures
  const futures: BinanceAdvancedData =
    futuresRes.status === 'fulfilled'
      ? futuresRes.value
      : {
          openInterest: null,
          fundingRate: null,
          topLongShortRatio: null,
          takerRatio: null,
          globalRatio: null,
          orderBookWalls: { bids: [], asks: [] },
          whaleTransactions: [],
          ticker24h: null,
        };

  const futuresSentiment = analyzeFuturesSentiment(futures);

  // Whales
  const whales = whalesRes.status === 'fulfilled' ? whalesRes.value : [];
  const buyWhales = whales.filter((w) => !w.isBuyerMaker);
  const sellWhales = whales.filter((w) => w.isBuyerMaker);
  const buyVolume = buyWhales.reduce((s, w) => s + w.quoteQty, 0);
  const sellVolume = sellWhales.reduce((s, w) => s + w.quoteQty, 0);
  const whaleNet = buyVolume - sellVolume;

  // DeFi TVL
  const tvlData = tvlRes.status === 'fulfilled' ? tvlRes.value : null;
  const tvlAnalysis = tvlData?.history
    ? analyzeTVLTrend(
        tvlData.history.map((h) => ({
          date: h.date,
          totalLiquidityUSD: h.totalLiquidityUSD,
        })),
      )
    : { trend: 'neutral' as const, change24h: 0, change7d: 0, change30d: 0 };

  // Ethereum
  const ethPrice = ethPriceRes.status === 'fulfilled' && ethPriceRes.value ? Number(ethPriceRes.value.ethusd) : null;
  const gas = gasRes.status === 'fulfilled' && gasRes.value ? Number(gasRes.value.ProposeGasPrice) : null;
  const ethActivity = gas !== null ? classifyGas(gas) : 'medium';

  // Build signals
  const signals = buildSignals(futures, whaleNet, whales.length, tvlAnalysis, ethActivity);

  // Composite score
  let bullWeight = 0;
  let bearWeight = 0;
  let totalWeight = 0;
  for (const s of signals) {
    totalWeight += s.weight;
    if (s.signal === 'bullish') bullWeight += s.weight;
    else if (s.signal === 'bearish') bearWeight += s.weight;
  }
  const compositeScore = totalWeight > 0 ? (bullWeight - bearWeight) / totalWeight : 0;

  let signal: AgentResult['signal'] = 'neutral';
  if (compositeScore > 0.15) signal = 'bullish';
  else if (compositeScore < -0.15) signal = 'bearish';

  // Confidence
  const sourceCount =
    (futuresRes.status === 'fulfilled' ? 1 : 0) +
    (whales.length > 0 ? 1 : 0) +
    (tvlData ? 1 : 0) +
    (ethPrice !== null ? 1 : 0);
  const confidence = Math.min(0.9, 0.3 + sourceCount * 0.15 + signals.length * 0.03);

  // Reasoning
  const reasoningParts = [
    `On-chain ${pair} — Futures: ${futuresSentiment.signal} (${(futuresSentiment.confidence * 100).toFixed(0)}%)`,
    `Whales: ${whales.length} trades >100K$ — net $${whaleNet.toLocaleString()}`,
  ];
  if (tvlData) {
    reasoningParts.push(`TVL ${tvlData.name}: ${tvlAnalysis.change7d.toFixed(1)}% sur 7j (${tvlAnalysis.trend})`);
  }
  if (gas !== null) {
    reasoningParts.push(`ETH gas: ${gas} gwei (${ethActivity}) | ETH: $${ethPrice ?? 'n/a'}`);
  }
  if (futuresSentiment.reasons.length > 0) {
    reasoningParts.push(...futuresSentiment.reasons.slice(0, 3));
  }
  reasoningParts.push(`Score: ${compositeScore.toFixed(3)} | Signal: ${signal.toUpperCase()}`);

  const data: OnChainData = {
    futures: {
      openInterest: futures.openInterest?.openInterest ?? null,
      fundingRate: futures.fundingRate?.fundingRate ?? null,
      topLongShortRatio: futures.topLongShortRatio?.longShortRatio ?? null,
      globalLongShortRatio: futures.globalRatio?.longShortRatio ?? null,
      sentiment: {
        signal: futuresSentiment.signal,
        confidence: futuresSentiment.confidence,
        reasons: futuresSentiment.reasons,
      },
    },
    whales: {
      count: whales.length,
      buy_volume_usd: buyVolume,
      sell_volume_usd: sellVolume,
      net_flow_usd: whaleNet,
    },
    defi: {
      tvl_change_7d_pct: tvlAnalysis.change7d,
      tvl_trend: tvlAnalysis.trend,
      protocol_name: tvlData?.name ?? null,
    },
    ethereum: {
      eth_price_usd: ethPrice,
      gas_gwei: gas,
      activity_level: ethActivity,
    },
    signals,
  };

  return {
    agent_name: 'onchain',
    signal,
    score: compositeScore,
    confidence,
    reasoning: reasoningParts.join('\n'),
    data: data as unknown as Record<string, unknown>,
    timestamp: new Date(),
  };
  } catch (error) {
    // Fail-closed sur erreur interne (forme de donnee inattendue, throw dans buildSignals, etc.)
    const errorMsg = error instanceof Error ? error.message : String(error);
    return {
      agent_name: 'onchain',
      signal: 'neutral',
      score: 0,
      confidence: 0,
      reasoning: `Erreur interne analyse on-chain ${pair}: ${errorMsg}`,
      data: { error: 'internal_error', message: errorMsg },
      timestamp: new Date(),
    };
  }
}
