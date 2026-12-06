import { providerJSON, assertRecord, assertFinite, assertFreshTimestamp } from './provider-validation.ts';
import type { ReadOptions } from './read-transport.ts';
// =============================================================================
// MIDAS — CoinGecko Data Provider
// Recupere prix, market data, historique et trending depuis CoinGecko API
// =============================================================================

const COINGECKO_BASE = 'https://api.coingecko.com/api/v3';
const REQUEST_TIMEOUT_MS = 15000;

interface CoinGeckoPrice {
  [coinId: string]: {
    usd: number;
    usd_24h_change?: number;
    usd_24h_vol?: number;
    usd_market_cap?: number;
    last_updated_at: number;
  };
}

interface CoinGeckoMarketData {
  last_updated: string;
  id: string;
  symbol: string;
  name: string;
  current_price: number;
  market_cap: number;
  market_cap_rank: number;
  total_volume: number;
  high_24h: number;
  low_24h: number;
  price_change_24h: number;
  price_change_percentage_24h: number;
  price_change_percentage_7d_in_currency: number;
  price_change_percentage_30d_in_currency: number;
  circulating_supply: number;
  total_supply: number | null;
  ath: number;
  ath_change_percentage: number;
  atl: number;
  atl_change_percentage: number;
}

interface CoinGeckoHistoricalPrice {
  prices: [number, number][];
  market_caps: [number, number][];
  total_volumes: [number, number][];
}

interface CoinGeckoTrendingCoin {
  item: {
    id: string;
    coin_id: number;
    name: string;
    symbol: string;
    market_cap_rank: number;
    thumb: string;
    score: number;
    data: {
      price: number;
      price_change_percentage_24h: Record<string, number>;
      market_cap: string;
      total_volume: string;
    };
  };
}

async function fetchCoinGecko(endpoint: string, params: Record<string, string>, options: ReadOptions): Promise<unknown> {
  const url = new URL(`${COINGECKO_BASE}${endpoint}`);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return providerJSON(url.toString(), { ...options, timeoutMs: options.timeoutMs ?? REQUEST_TIMEOUT_MS,
    headers: { Accept: 'application/json' } });
}

/** USD indicative prices, never an executable quote or a USD/USDT conversion. */
export async function getPrice(
  coinIds: string[],
  options: ReadOptions & { include24hChange?: boolean; includeVolume?: boolean; includeMarketCap?: boolean } = {},
): Promise<CoinGeckoPrice> {
  if (!coinIds.length || coinIds.length > 250 || coinIds.some(id => !/^[a-z0-9-]+$/.test(id)) || new Set(coinIds).size !== coinIds.length) throw Error('Invalid coin IDs');
  const params: Record<string, string> = { ids: coinIds.join(','), vs_currencies: 'usd', include_last_updated_at: 'true' };
  if (options.include24hChange) params.include_24hr_change = 'true';
  if (options.includeVolume) params.include_24hr_vol = 'true';
  if (options.includeMarketCap) params.include_market_cap = 'true';
  const body = await fetchCoinGecko('/simple/price', params, options);
  assertRecord(body);
  if (Object.keys(body).length !== coinIds.length) throw Error('Incomplete price response');
  for (const id of coinIds) {
    const row = body[id]; assertRecord(row);
    assertFinite(row.usd, Number.MIN_VALUE); assertFinite(row.last_updated_at);
    assertFreshTimestamp(row.last_updated_at * 1000);
    for (const [field, required, minimum] of [
      ['usd_24h_change', options.include24hChange, -Infinity],
      ['usd_24h_vol', options.includeVolume, 0], ['usd_market_cap', options.includeMarketCap, 0],
    ] as const) if (required || row[field] !== undefined) assertFinite(row[field], minimum);
  }
  return body as unknown as CoinGeckoPrice;
}

export async function getMarketData(
  coinIds: string[], options: ReadOptions & { perPage?: number; page?: number; sparkline?: boolean } = {},
): Promise<CoinGeckoMarketData[]> {
  const perPage = options.perPage ?? 50, page = options.page ?? 1;
  if (!coinIds.length || coinIds.length > 250 || new Set(coinIds).size !== coinIds.length || coinIds.some(id => !/^[a-z0-9-]+$/.test(id)) ||
      !Number.isInteger(perPage) || perPage < 1 || perPage > 250 || !Number.isSafeInteger(page) || page < 1) throw Error('Invalid market request');
  const body = await fetchCoinGecko('/coins/markets', { vs_currency: 'usd', ids: coinIds.join(','), order: 'market_cap_desc',
    per_page: String(perPage), page: String(page), sparkline: String(options.sparkline ?? false), price_change_percentage: '7d,30d' }, options);
  const expected = Math.min(perPage, Math.max(0, coinIds.length - (page - 1) * perPage));
  if (!Array.isArray(body) || body.length !== expected) throw Error('Incomplete market page');
  const seen = new Set<string>();
  for (const row of body) {
    assertRecord(row);
    if (typeof row.id !== 'string' || !coinIds.includes(row.id) || seen.has(row.id) || typeof row.symbol !== 'string' || typeof row.name !== 'string') throw Error('Mismatched market identity');
    seen.add(row.id); assertFinite(row.current_price, Number.MIN_VALUE);
    for (const field of ['market_cap', 'market_cap_rank', 'total_volume', 'high_24h', 'low_24h', 'circulating_supply', 'ath', 'atl']) assertFinite(row[field], 0);
    for (const field of ['price_change_24h', 'price_change_percentage_24h', 'price_change_percentage_7d_in_currency', 'price_change_percentage_30d_in_currency', 'ath_change_percentage', 'atl_change_percentage']) assertFinite(row[field]);
    if (row.total_supply !== null) assertFinite(row.total_supply, 0);
    assertFreshTimestamp(typeof row.last_updated === 'string' ? Date.parse(row.last_updated) : NaN);
  }
  return body as unknown as CoinGeckoMarketData[];
}

/** Provider samples retain their timestamps. These are not regularly spaced candles. */
export async function getHistoricalPrices(coinId: string, days: number | 'max', options: ReadOptions = {}): Promise<CoinGeckoHistoricalPrice> {
  if (!/^[a-z0-9-]+$/.test(coinId) || (days !== 'max' && (!Number.isInteger(days) || days < 1 || days > 365))) throw Error('Invalid historical request');
  const body = await fetchCoinGecko(`/coins/${coinId}/market_chart`, { vs_currency: 'usd', days: String(days) }, options);
  assertRecord(body);
  const now = Date.now();
  let timestamps: number[] | undefined;
  for (const field of ['prices', 'market_caps', 'total_volumes']) {
    const series = body[field];
    if (!Array.isArray(series) || !series.length) throw Error('Missing historical series');
    let previous = 0;
    const dates = series.map((point: unknown) => {
      if (!Array.isArray(point) || point.length !== 2) throw Error('Invalid historical point');
      const [time, value] = point; assertFinite(value, field === 'prices' ? Number.MIN_VALUE : 0);
      if (!Number.isSafeInteger(time) || time <= previous || time > now + 5000 || (days !== 'max' && time < now - days * 86400000 - 300000)) throw Error('Invalid historical ordering or bounds');
      previous = time; return time as number;
    });
    assertFreshTimestamp(previous, 36 * 3600000, now);
    if (timestamps && (timestamps.length !== dates.length || timestamps.some((time, i) => dates[i] !== time))) throw Error('Unaligned historical series');
    timestamps = dates;
  }
  return body as unknown as CoinGeckoHistoricalPrice;
}

export async function getTrending(options: ReadOptions = {}): Promise<CoinGeckoTrendingCoin[]> {
  const body = await fetchCoinGecko('/search/trending', {}, options); assertRecord(body);
  if (!Array.isArray(body.coins) || body.coins.some(row => !row?.item || typeof row.item.id !== 'string' || typeof row.item.symbol !== 'string')) throw Error('Invalid trending response');
  return body.coins;
}

export type { CoinGeckoPrice, CoinGeckoMarketData, CoinGeckoHistoricalPrice, CoinGeckoTrendingCoin };
