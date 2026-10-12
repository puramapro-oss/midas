// =============================================================================
// MIDAS — CoinMarketCap Provider
// 10K crédits/mois, 30 req/min. Header X-CMC_PRO_API_KEY.
// Cache Upstash : 60s pour quotes, 5min pour listings et global metrics.
// =============================================================================

import { cacheGetOrSet } from '@/lib/cache/upstash';
import { providerJSON, assertRecord, assertFinite, assertFreshTimestamp } from './provider-validation.ts';
import type { ReadOptions } from './read-transport.ts';

const CMC_BASE = 'https://pro-api.coinmarketcap.com';
const TIMEOUT_MS = 15000;

function getKey(): string | null {
  return process.env.COINMARKETCAP_API_KEY?.trim() || null;
}

async function cmcFetch(path: string, options: ReadOptions = {}): Promise<unknown> {
  const key = getKey();
  if (!key) throw Error('CoinMarketCap access unavailable');
  const body = await providerJSON(`${CMC_BASE}${path}`, {
    ...options, timeoutMs: options.timeoutMs ?? TIMEOUT_MS,
    headers: { 'X-CMC_PRO_API_KEY': key, Accept: 'application/json' },
  });
  assertRecord(body); assertRecord(body.status);
  if (body.status.error_code !== 0 || body.data == null) throw Error('CoinMarketCap result unavailable');
  return body.data;
}

function assertCmcQuote(value: unknown): asserts value is CmcListing {
  assertRecord(value); assertFinite(value.id, 1);
  if (!Number.isSafeInteger(value.id) || typeof value.symbol !== 'string' || !value.symbol) throw Error('Invalid asset identity');
  for (const field of ['name', 'slug']) if (typeof value[field] !== 'string' || !value[field]) throw Error('Invalid asset identity');
  for (const field of ['cmc_rank', 'num_market_pairs', 'circulating_supply', 'total_supply']) assertFinite(value[field], 0);
  if (value.max_supply !== null) assertFinite(value.max_supply, 0);
  assertRecord(value.quote); assertRecord(value.quote.USD);
  for (const field of ['percent_change_1h', 'percent_change_24h', 'percent_change_7d']) assertFinite(value.quote.USD[field]);
  for (const field of ['market_cap', 'market_cap_dominance']) assertFinite(value.quote.USD[field], 0);
  assertFinite(value.quote.USD.price, Number.MIN_VALUE); assertFinite(value.quote.USD.volume_24h, 0);
  if (typeof value.quote.USD.last_updated !== 'string') throw Error('Missing quote timestamp');
  assertFreshTimestamp(Date.parse(value.quote.USD.last_updated));
}

export interface CmcListing {
  id: number;
  name: string;
  symbol: string;
  slug: string;
  cmc_rank: number;
  num_market_pairs: number;
  circulating_supply: number;
  total_supply: number;
  max_supply: number | null;
  quote: {
    USD: {
      last_updated: string;
      price: number;
      volume_24h: number;
      percent_change_1h: number;
      percent_change_24h: number;
      percent_change_7d: number;
      market_cap: number;
      market_cap_dominance: number;
    };
  };
}

export async function fetchTopListings(limit = 100, options: ReadOptions = {}): Promise<CmcListing[]> {
  if (!Number.isInteger(limit) || limit < 1 || limit > 5000 || options.signal?.aborted) return [];
  try {
    const load = () => cmcFetch(`/v1/cryptocurrency/listings/latest?limit=${limit}&convert=USD`, options);
    const data = Object.keys(options).length ? await load() : await cacheGetOrSet(`cmc:v2:listings:${limit}`, load, 60);
    if (options.signal?.aborted || !Array.isArray(data) || data.length > limit) return [];
    const seen = new Set<number>();
    for (const row of data) { assertCmcQuote(row); if (seen.has(row.id)) throw Error('Duplicate asset'); seen.add(row.id); }
    return data;
  } catch { return []; }
}

/** A symbol may identify several assets. Ambiguity is unavailable, never first-match. */
export async function fetchQuote(symbol: string, options: ReadOptions = {}): Promise<CmcListing | null> {
  const identity = symbol.toUpperCase();
  if (!/^[A-Z0-9]{1,32}$/.test(identity) || options.signal?.aborted) return null;
  try {
    const load = () => cmcFetch(`/v2/cryptocurrency/quotes/latest?symbol=${identity}&convert=USD`, options);
    const data = Object.keys(options).length ? await load() : await cacheGetOrSet(`cmc:v2:quote:${identity}`, load, 60);
    if (options.signal?.aborted) return null;
    assertRecord(data);
    if (Object.keys(data).length !== 1 || !Array.isArray(data[identity]) || data[identity].length !== 1) return null;
    const quote = data[identity][0]; assertCmcQuote(quote);
    return quote.symbol === identity ? quote : null;
  } catch { return null; }
}

export interface CmcGlobalMetrics {
  active_cryptocurrencies: number;
  total_cryptocurrencies: number;
  active_market_pairs: number;
  active_exchanges: number;
  btc_dominance: number;
  eth_dominance: number;
  quote: {
    USD: {
      total_market_cap: number;
      total_volume_24h: number;
      total_market_cap_yesterday_percentage_change: number;
    };
  };
}

export async function fetchGlobalMetrics(options: ReadOptions = {}): Promise<CmcGlobalMetrics | null> {
  if (options.signal?.aborted) return null;
  try {
    const load = () => cmcFetch('/v1/global-metrics/quotes/latest?convert=USD', options);
    const data = Object.keys(options).length ? await load() : await cacheGetOrSet('cmc:v2:global', load, 60);
    if (options.signal?.aborted) return null;
    assertRecord(data); assertRecord(data.quote); assertRecord(data.quote.USD);
    for (const field of ['active_cryptocurrencies', 'total_cryptocurrencies', 'active_market_pairs', 'active_exchanges', 'btc_dominance', 'eth_dominance']) assertFinite(data[field], 0);
    for (const field of ['total_market_cap', 'total_volume_24h']) assertFinite(data.quote.USD[field], 0);
    assertFinite(data.quote.USD.total_market_cap_yesterday_percentage_change);
    if (typeof data.quote.USD.last_updated !== 'string') throw Error('Missing metrics timestamp');
    assertFreshTimestamp(Date.parse(data.quote.USD.last_updated));
    return data as unknown as CmcGlobalMetrics;
  } catch { return null; }
}
