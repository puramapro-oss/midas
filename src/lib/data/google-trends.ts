// Daily-trends is an approximate, bounded observation, not search volume.
// Refusal/unknown schema never means zero interest. No alternate origin.
import { cacheGetOrSet } from '@/lib/cache/upstash';
import { providerJSON, assertText, assertFreshTimestamp, unavailableRead } from './provider-validation';

interface TrendItem { title: { query: string } }
interface DailyTrendsResponse {
  default: { trendingSearchesDays: Array<{ date: string; trendingSearches: TrendItem[] }> };
}

function validateDaily(data: DailyTrendsResponse): TrendItem[] {
  const days = data?.default?.trendingSearchesDays;
  if (!Array.isArray(days) || days.length === 0) unavailableRead('invalid_payload');
  const all: TrendItem[] = [];
  for (const day of days) {
    if (!/^\d{8}$/.test(day.date) || !Array.isArray(day.trendingSearches)) unavailableRead('invalid_payload');
    const iso = day.date.slice(0, 4) + '-' + day.date.slice(4, 6) + '-' + day.date.slice(6, 8);
    const time = Date.parse(iso);
    assertFreshTimestamp(time, 3 * 86400_000);
    if (new Date(time).toISOString().slice(0, 10) !== iso) unavailableRead('invalid_payload');
    for (const item of day.trendingSearches) { assertText(item?.title?.query); all.push(item); }
  }
  return all;
}

/** First daily-trends page only; zero means absent from this validated sample. */
export async function getTrendScore(keyword: string, geo = 'US'): Promise<number | null> {
  assertText(keyword);
  if (!/^[A-Z]{2}$/.test(geo)) unavailableRead('invalid_payload');
  const data = await cacheGetOrSet('trends:v2:' + geo, async signal => {
    const body = await providerJSON('https://trends.google.com/trends/api/dailytrends?geo=' + geo + '&hl=en-US&ns=15',
      { signal, jsonPrefix: 'google-xssi', headers: { Accept: 'application/json' } }) as DailyTrendsResponse;
    validateDaily(body);
    return body;
  }, 1800);
  const all = validateDaily(data);
  const idx = all.findIndex(item => item.title.query.toLowerCase().includes(keyword.toLowerCase()));
  return idx === -1 ? 0 : Math.max(0, 100 - idx * 5);
}

export interface CryptoTrendSnapshot {
  bitcoin: number | null;
  ethereum: number | null;
  crypto: number | null;
  fomoIndex: number | null;
  coverage: 'daily_trends_sample';
}

export async function fetchCryptoTrends(): Promise<CryptoTrendSnapshot> {
  const [bitcoin, ethereum, crypto] = await Promise.all([
    getTrendScore('bitcoin'), getTrendScore('ethereum'), getTrendScore('crypto'),
  ]);
  const values = [bitcoin, ethereum, crypto].filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  return { bitcoin, ethereum, crypto,
    fomoIndex: values.length ? Math.round(values.reduce((a, b) => a + b, 0) / values.length) : null,
    coverage: 'daily_trends_sample' };
}
