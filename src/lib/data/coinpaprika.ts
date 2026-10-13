// =============================================================================
// MIDAS — CoinPaprika Provider (sans clé)
// 20K calls/mois. Cache Upstash 60-300s.
// =============================================================================

import { cacheGetOrSet } from '@/lib/cache/upstash';
import { providerJSON, assertFinite, assertFreshTimestamp, assertText, unavailableRead, uniqueObservations } from './provider-validation';

const PAPRIKA_BASE = 'https://api.coinpaprika.com/v1';
async function paprikaFetch<T>(path: string, signal?: AbortSignal): Promise<T> {
  return await providerJSON(`${PAPRIKA_BASE}${path}`, { signal }) as T;
}

export interface PaprikaTicker {
  id: string;
  name: string;
  symbol: string;
  rank: number;
  circulating_supply: number;
  total_supply: number;
  max_supply: number;
  beta_value: number;
  last_updated: string;
  quotes: {
    USD: {
      price: number;
      volume_24h: number;
      volume_24h_change_24h: number;
      market_cap: number;
      market_cap_change_24h: number;
      percent_change_15m: number;
      percent_change_30m: number;
      percent_change_1h: number;
      percent_change_6h: number;
      percent_change_12h: number;
      percent_change_24h: number;
      percent_change_7d: number;
      percent_change_30d: number;
      percent_change_1y: number;
      ath_price: number;
      ath_date: string;
      percent_from_price_ath: number;
    };
  };
}

export async function fetchTickers(): Promise<PaprikaTicker[]> {
  const data = await cacheGetOrSet(
    'paprika:tickers:v2',
    async (signal) => validateTickers(await paprikaFetch<PaprikaTicker[]>('/tickers', signal)),
    120,
  );
  return validateTickers(data);
}

function validateTickers(data: PaprikaTicker[]): PaprikaTicker[] {
  if (!Array.isArray(data)) unavailableRead('invalid_payload');
  for (const ticker of data) {
    assertText(ticker?.id); assertText(ticker.symbol); assertText(ticker.name);
    assertFreshTimestamp(Date.parse(ticker.last_updated));
    assertFinite(ticker.quotes?.USD?.price, Number.MIN_VALUE);
    assertFinite(ticker.quotes.USD.volume_24h, 0); assertFinite(ticker.quotes.USD.market_cap, 0);
    assertFinite(ticker.rank, 0); assertFinite(ticker.circulating_supply, 0);
  }
  return uniqueObservations(data, row => row.id);
}

export async function fetchTickerById(id: string): Promise<PaprikaTicker | null> {
  assertText(id);
  const data = await cacheGetOrSet(
    `paprika:ticker:v2:${id}`,
    async (signal) => {
      const ticker = validateTickers([await paprikaFetch<PaprikaTicker>(`/tickers/${encodeURIComponent(id)}`, signal)])[0];
      if (ticker.id !== id) unavailableRead('invalid_payload');
      return ticker;
    },
    60,
  );
  if (data.id !== id) unavailableRead('invalid_payload');
  return validateTickers([data])[0];
}

export interface PaprikaEvent {
  id: string;
  date: string;
  date_to: string | null;
  name: string;
  description: string;
  is_conference: boolean;
  link: string;
  proof_image_link: string;
}

export async function fetchEvents(coinId: string): Promise<PaprikaEvent[]> {
  const data = await cacheGetOrSet(
    `paprika:events:v2:${coinId}`,
    async (signal) => paprikaFetch<PaprikaEvent[]>(`/coins/${encodeURIComponent(coinId)}/events`, signal),
    3600,
  );
  if (!Array.isArray(data)) unavailableRead('invalid_payload');
  for (const event of data) { assertText(event?.id); assertText(event.name); assertFinite(Date.parse(event.date)); }
  return uniqueObservations(data, event => event.id);
}

export interface PaprikaTweet {
  date: string;
  user_name: string;
  user_image_link: string;
  status: string;
  is_retweet: boolean;
  retweet_count: number;
  like_count: number;
  status_link: string;
  status_id: string;
}

export async function fetchTwitter(coinId: string): Promise<PaprikaTweet[]> {
  const data = await cacheGetOrSet(
    `paprika:twitter:v2:${coinId}`,
    async (signal) => paprikaFetch<PaprikaTweet[]>(`/coins/${encodeURIComponent(coinId)}/twitter`, signal),
    600,
  );
  if (!Array.isArray(data)) unavailableRead('invalid_payload');
  for (const tweet of data) {
    assertText(tweet?.status_id); assertText(tweet.status); assertFreshTimestamp(Date.parse(tweet.date), 7 * 86400_000);
    assertFinite(tweet.like_count, 0); assertFinite(tweet.retweet_count, 0);
  }
  return uniqueObservations(data, tweet => tweet.status_id);
}
