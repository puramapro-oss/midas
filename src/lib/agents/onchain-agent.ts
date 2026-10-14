// Existing on-chain adapters and weights; availability is source evidence, not a permission.
import type { AgentResult } from '@/lib/agents/types';
import { getAdvancedData, analyzeFuturesSentiment, type BinanceAdvancedData } from '@/lib/exchange/binance-advanced';
import { getTVL } from '@/lib/data/defillama';
import { fetchEthPrice, fetchGasOracle } from '@/lib/data/etherscan';
import { fetchWhaleTrades } from '@/lib/data/binance';
import { buildSignals, observationTime, sevenDayChange } from './onchain-agent-signals';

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

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const positive = (v: unknown): v is number => finite(v) && v > 0;
const decimal = (v: unknown): number | null => typeof v === 'string' && /^\d+(?:\.\d+)?$/.test(v) && Number.isFinite(Number(v)) ? Number(v) : null;

function validatedFutures(input: unknown, symbol: string): BinanceAdvancedData {
  const data: BinanceAdvancedData = { openInterest: null, fundingRate: null, topLongShortRatio: null,
    takerRatio: null, globalRatio: null, orderBookWalls: { bids: [], asks: [] }, whaleTransactions: [], ticker24h: null };
  if (!record(input)) return data;
  const dated = (row: unknown, key: string): row is Record<string, unknown> =>
    record(row) && row.symbol === symbol && observationTime(row[key]) !== null;
  const oi = input.openInterest;
  if (dated(oi, 'time') && finite(oi.openInterest) && oi.openInterest >= 0) data.openInterest = oi as unknown as NonNullable<BinanceAdvancedData['openInterest']>;
  const funding = input.fundingRate;
  if (dated(funding, 'fundingTime') && finite(funding.fundingRate) && positive(funding.markPrice)) data.fundingRate = funding as unknown as NonNullable<BinanceAdvancedData['fundingRate']>;
  for (const key of ['topLongShortRatio', 'globalRatio'] as const) {
    const row = input[key];
    if (dated(row, 'timestamp') && finite(row.longAccount) && row.longAccount >= 0 && row.longAccount <= 1 &&
        finite(row.shortAccount) && row.shortAccount > 0 && row.shortAccount <= 1 && finite(row.longShortRatio) && row.longShortRatio >= 0 &&
        Math.abs(row.longAccount + row.shortAccount - 1) <= .001 && Math.abs(row.longAccount / row.shortAccount - row.longShortRatio) <= .001) {
      data[key] = row as unknown as NonNullable<BinanceAdvancedData[typeof key]>;
    }
  }
  // Current ticker/walls adapters discard observation dates. They remain unknown,
  // and cannot supply a dated signal by substituting the collection time.
  return data;
}

function validatedWhales(input: unknown) {
  if (!Array.isArray(input) || input.length === 0) return null; // Adapter also returns [] on outage.
  let previous = 0, buy = 0, sell = 0;
  for (const row of input) {
    if (!record(row)) return null;
    const time = observationTime(row.time);
    if (time === null || time < previous || !positive(row.price) || !positive(row.qty) || !positive(row.quoteQty) || row.quoteQty < 100_000 ||
        typeof row.isBuyerMaker !== 'boolean' || !Number.isFinite(row.price * row.qty) ||
        Math.abs(row.price * row.qty - row.quoteQty) > Math.max(1, row.quoteQty) * 1e-8) return null;
    previous = time;
    if (row.isBuyerMaker) sell += row.quoteQty; else buy += row.quoteQty;
  }
  if (!Number.isFinite(buy) || !Number.isFinite(sell) || !Number.isFinite(buy - sell)) return null;
  return { count: input.length, buy, sell, net: buy - sell, observed_at: new Date(previous).toISOString() };
}

export async function analyzeOnChain(pair: string): Promise<AgentResult> {
  try {
    const symbol = extractCoinSymbol(pair);
    const protocol = TVL_PROTOCOL_MAP[symbol.toUpperCase()];
    const [futuresRes, whalesRes, tvlRes, ethPriceRes, gasRes] = await Promise.allSettled([
      getAdvancedData(pair), fetchWhaleTrades(pairToBinanceSymbol(pair), 100_000),
      protocol ? getTVL(protocol) : Promise.resolve(null), fetchEthPrice(), fetchGasOracle(),
    ]);
    const futures = validatedFutures(futuresRes.status === 'fulfilled' ? futuresRes.value : null, pairToBinanceSymbol(pair));
    const futureDates = [futures.openInterest?.time, futures.fundingRate?.fundingTime,
      futures.topLongShortRatio?.timestamp, futures.globalRatio?.timestamp].map(v => observationTime(v)).filter((v): v is number => v !== null);
    const futuresAvailable = futureDates.length > 0;
    const futuresSentiment = futuresAvailable ? analyzeFuturesSentiment(futures) : null;
    const whales = validatedWhales(whalesRes.status === 'fulfilled' ? whalesRes.value : null);
    const tvlData = tvlRes.status === 'fulfilled' ? tvlRes.value : null;
    const tvl = sevenDayChange(tvlData?.history, row => row.totalLiquidityUSD);
    const tvlAnalysis = tvl ? { change7d: tvl.delta_pct, trend: tvl.delta_pct > 5 ? 'bullish' as const : tvl.delta_pct < -5 ? 'bearish' as const : 'neutral' as const } : null;
    const priceData = ethPriceRes.status === 'fulfilled' ? ethPriceRes.value : null;
    const priceTime = observationTime(priceData?.ethusd_timestamp);
    const rawPrice = decimal(priceData?.ethusd);
    const ethPrice = priceTime !== null && rawPrice !== null && rawPrice > 0 ? rawPrice : null;
    const gasData = gasRes.status === 'fulfilled' ? gasRes.value : null;
    // The current gas adapter has no observation time: retain absence explicitly.
    const gasTime = record(gasData) ? observationTime(gasData.observed_at) : null;
    const gasValue = decimal(gasData?.ProposeGasPrice);
    const gas = gasTime !== null ? gasValue : null;
    const ethActivity = gas !== null ? classifyGas(gas) : null;
    const sourceCount = Number(futuresAvailable) + Number(!!whales) + Number(!!tvl) + Number(ethPrice !== null);
    const signals = buildSignals(futures, whales?.net ?? null, whales?.count ?? null, tvlAnalysis, sourceCount ? ethActivity : null);
    let bullWeight = 0, bearWeight = 0, totalWeight = 0;
    for (const s of signals) {
      totalWeight += s.weight;
      if (s.signal === 'bullish') bullWeight += s.weight;
      else if (s.signal === 'bearish') bearWeight += s.weight;
    }
    const score = totalWeight > 0 ? (bullWeight - bearWeight) / totalWeight : 0;
    const signal = score > .15 ? 'bullish' : score < -.15 ? 'bearish' : 'neutral';
    // Original four-source heuristic and cap retained. It is not calibrated probability.
    const confidence = sourceCount ? Math.min(.9, .3 + sourceCount * .15 + signals.length * .03) : 0;
    const source = (url: string, available: boolean, observed: string | null) => ({ source: url, available, observed_at: observed, freshness: 'unknown' });
    const sources = [
      { ...source('https://fapi.binance.com', futuresAvailable, futureDates.length ? new Date(Math.min(...futureDates)).toISOString() : null),
        observations: [
          ['openInterest', futures.openInterest?.time], ['fundingRate', futures.fundingRate?.fundingTime],
          ['topLongShortRatio', futures.topLongShortRatio?.timestamp], ['globalRatio', futures.globalRatio?.timestamp],
        ].map(([metric, date]) => ({ metric, observed_at: observationTime(date) === null ? null : new Date(observationTime(date)!).toISOString() })) },
      source('https://api.binance.com/api/v3/aggTrades', !!whales, whales?.observed_at ?? null),
      { ...source(`https://api.llama.fi/protocol/${protocol ?? 'unknown'}`, !!tvl, tvl?.observed_at ?? null), period_start: tvl?.period_start ?? null },
      source('https://api.etherscan.io/api?module=stats&action=ethprice', ethPrice !== null, ethPrice !== null ? new Date(priceTime!).toISOString() : null),
      source('https://api.etherscan.io/api?module=gastracker&action=gasoracle', gas !== null, gas !== null ? new Date(gasTime!).toISOString() : null),
    ];
    const reasons = [
      `On-chain ${pair} — ${sourceCount ? 'observations partielles, fraîcheur inconnue' : 'sources indisponibles'}`,
      futuresSentiment ? `Futures: ${futuresSentiment.signal} (indice heuristique ${futuresSentiment.confidence}%)` : 'Futures indisponibles',
      whales ? `Whales: ${whales.count} trades — net $${whales.net}` : 'Whales indisponibles (vide ou invalide)',
      tvl ? `TVL ${tvlData?.name}: ${tvl.delta_pct.toFixed(1)}% sur 7j` : 'TVL indisponible',
      ethPrice !== null ? `ETH: $${ethPrice}` : 'Prix ETH indisponible',
      gas !== null ? `Gas: ${gas} gwei (${ethActivity})` : 'Gas daté indisponible',
      ...signals.map(s => s.description),
    ];
    return { agent_name: 'onchain', signal, score, confidence, reasoning: reasons.join('\n'), timestamp: new Date(), data: {
      available: sourceCount > 0,
      availability: sourceCount === 4 && gas !== null ? 'available' : sourceCount ? 'partial' : 'unavailable',
      unavailable_reason: sourceCount ? null : 'no_valid_source_observation', confidence_kind: 'heuristic_uncalibrated', sources,
      futures: { openInterest: futures.openInterest?.openInterest ?? null, fundingRate: futures.fundingRate?.fundingRate ?? null,
        topLongShortRatio: futures.topLongShortRatio?.longShortRatio ?? null, globalLongShortRatio: futures.globalRatio?.longShortRatio ?? null, sentiment: futuresSentiment },
      whales: { count: whales?.count ?? null, buy_volume_usd: whales?.buy ?? null, sell_volume_usd: whales?.sell ?? null, net_flow_usd: whales?.net ?? null },
      defi: { tvl_change_7d_pct: tvl?.delta_pct ?? null, tvl_trend: tvlAnalysis?.trend ?? null, protocol_name: tvl ? tvlData?.name ?? null : null },
      ethereum: { eth_price_usd: ethPrice, gas_gwei: gas, activity_level: ethActivity }, signals,
    } };
  } catch {
    return { agent_name: 'onchain', signal: 'neutral', score: 0, confidence: 0,
      reasoning: 'Analyse on-chain indisponible : erreur interne',
      data: { available: false, availability: 'unavailable', unavailable_reason: 'internal_error', error: 'internal_error' }, timestamp: new Date() };
  }
}
