// =============================================================================
// MIDAS — DeFiLlama Data Provider
// Recupere TVL, protocoles et donnees DeFi depuis DeFiLlama API (gratuit)
// =============================================================================

import { providerJSON, assertRecord, assertFinite, assertFreshTimestamp } from './provider-validation.ts';
import type { ReadOptions } from './read-transport.ts';

const DEFILLAMA_BASE = 'https://api.llama.fi';
const REQUEST_TIMEOUT_MS = 15000;

export interface ProtocolTVL {
  id: string;
  name: string;
  symbol: string;
  chain: string;
  chains: string[];
  tvl: number;
  change_1h: number | null;
  change_1d: number | null;
  change_7d: number | null;
  category: string;
  url: string;
  logo: string;
  mcap: number | null;
}

export interface ProtocolDetail {
  id: string;
  name: string;
  symbol: string;
  chain: string;
  chains: string[];
  tvl: Array<{ date: number; totalLiquidityUSD: number }>;
  currentChainTvls: Record<string, number>;
  category: string;
  url: string;
}

export interface ChainTVL {
  date: number;
  totalLiquidityUSD: number;
}

async function fetchDeFiLlama(endpoint: string, options: ReadOptions = {}): Promise<unknown> {
  return providerJSON(`${DEFILLAMA_BASE}${endpoint}`, {
    ...options, timeoutMs: options.timeoutMs ?? REQUEST_TIMEOUT_MS, headers: { Accept: 'application/json' },
  });
}

function validateTvlHistory(value: unknown): asserts value is ChainTVL[] {
  if (!Array.isArray(value) || !value.length) throw Error('TVL history unavailable');
  let previous = 0;
  for (const row of value) {
    assertRecord(row); assertFinite(row.date, 1); assertFinite(row.totalLiquidityUSD, 0);
    if (!Number.isSafeInteger(row.date) || row.date <= previous || row.date * 1000 > Date.now() + 5000) throw Error('Invalid TVL chronology');
    previous = row.date;
  }
  assertFreshTimestamp(previous * 1000, 36 * 3600000);
}

/** Locate the actual UTC reference day; missing/zero baselines are not zero change. */
function tvlChange(history: ChainTVL[], days: number): number {
  const latest = history[history.length - 1];
  const day = Math.floor(latest.date / 86400) - days;
  const reference = history.findLast(row => Math.floor(row.date / 86400) === day);
  if (!reference || reference.totalLiquidityUSD <= 0) throw Error('TVL reference day unavailable');
  const change = (latest.totalLiquidityUSD - reference.totalLiquidityUSD) / reference.totalLiquidityUSD * 100;
  assertFinite(change);
  return change;
}

/**
 * Recupere la TVL actuelle d'un protocole specifique.
 * @param protocol - Slug du protocole (ex: 'aave', 'uniswap', 'lido')
 */
export async function getTVL(protocol: string, options: ReadOptions = {}): Promise<{
  name: string; tvl: number; chainTvls: Record<string, number>; history: ChainTVL[];
}> {
  if (!/^[a-z0-9-]{1,128}$/.test(protocol)) throw Error('Invalid protocol');
  const data = await fetchDeFiLlama(`/protocol/${protocol}`, options);
  assertRecord(data); validateTvlHistory(data.tvl); assertRecord(data.currentChainTvls);
  if (typeof data.name !== 'string' || !data.name) throw Error('Invalid protocol identity');
  for (const amount of Object.values(data.currentChainTvls)) assertFinite(amount, 0);
  return { name: data.name, tvl: data.tvl[data.tvl.length - 1].totalLiquidityUSD,
    chainTvls: data.currentChainTvls as Record<string, number>, history: data.tvl };
}

/**
 * Liste tous les protocoles DeFi avec leurs TVL.
 * @param limit - Nombre max de protocoles a retourner (defaut: 100)
 */
export async function getProtocols(limit: number = 100, options: ReadOptions = {}): Promise<ProtocolTVL[]> {
  if (!Number.isInteger(limit) || limit < 1 || limit > 5000) throw Error('Invalid protocol limit');
  const data = await fetchDeFiLlama('/protocols', options);
  if (!Array.isArray(data)) throw Error('Invalid protocols');
  const seen = new Set<string>();
  for (const row of data) {
    assertRecord(row); assertFinite(row.tvl, 0);
    if (typeof row.id !== 'string' || !row.id || seen.has(row.id) || typeof row.name !== 'string' || !Array.isArray(row.chains) || row.chains.some(chain => typeof chain !== 'string')) throw Error('Invalid protocol identity');
    for (const key of ['change_1h', 'change_1d', 'change_7d', 'mcap']) if (row[key] != null) assertFinite(row[key]);
    seen.add(row.id);
  }
  return (data as unknown as ProtocolTVL[]).filter(p => p.tvl > 0).sort((a, b) => b.tvl - a.tvl).slice(0, limit);
}

/**
 * Recupere la TVL historique d'une blockchain specifique.
 * @param chain - Nom de la chain (ex: 'Ethereum', 'Solana', 'Arbitrum')
 */
export async function getChainTVL(chain: string, options: ReadOptions = {}): Promise<{
  chain: string; currentTvl: number; history: ChainTVL[]; change7d: number;
}> {
  if (!/^[A-Za-z0-9 _-]{1,128}$/.test(chain)) throw Error('Invalid chain');
  const data = await fetchDeFiLlama(`/v2/historicalChainTvl/${encodeURIComponent(chain)}`, options);
  validateTvlHistory(data);
  return { chain, currentTvl: data[data.length - 1].totalLiquidityUSD, history: data, change7d: tvlChange(data, 7) };
}

/**
 * Recupere les top protocoles par chain.
 */
export async function getTopProtocolsByChain(
  chain: string,
  limit: number = 20,
  options: ReadOptions = {}
): Promise<ProtocolTVL[]> {
  if (!chain || !Number.isInteger(limit) || limit < 1 || limit > 500) throw Error('Invalid protocol filter');
  const protocols = await getProtocols(500, options);

  return protocols
    .filter((p) => p.chains.includes(chain))
    .slice(0, limit);
}

/**
 * Calcule un score DeFi global pour une analyse de marche.
 * TVL en hausse = bullish, en baisse = bearish.
 */
export function analyzeTVLTrend(
  history: Array<{ date: number; totalLiquidityUSD: number }>
): {
  trend: 'bullish' | 'bearish' | 'neutral';
  change24h: number;
  change7d: number;
  change30d: number;
} {
  validateTvlHistory(history);
  const change24h = tvlChange(history, 1);
  const change7d = tvlChange(history, 7);
  const change30d = tvlChange(history, 30);

  let trend: 'bullish' | 'bearish' | 'neutral' = 'neutral';
  if (change7d > 5 && change24h > 0) {
    trend = 'bullish';
  } else if (change7d < -5 && change24h < 0) {
    trend = 'bearish';
  }

  return { trend, change24h, change7d, change30d };
}
