// =============================================================================
// MIDAS — NewsAPI Provider
// 100 req/jour (free tier). Header X-Api-Key. Cache 5min.
// Détection mots-clés bullish/bearish pour scoring sentiment.
// =============================================================================

import { cacheGetOrSet } from '@/lib/cache/upstash';
import { providerJSON, assertFreshTimestamp, assertText, unavailableRead, uniqueObservations } from './provider-validation';

const NEWS_BASE = 'https://newsapi.org/v2';

function getKey(): string | null {
  return process.env.NEWSAPI_API_KEY?.trim() || null;
}

const BULLISH_KEYWORDS = [
  'etf approved', 'adoption', 'partnership', 'integration', 'institutional',
  'all-time high', 'rally', 'surge', 'breakout', 'bullish', 'accumulation',
  'halving', 'upgrade', 'mainnet launch',
];

const BEARISH_KEYWORDS = [
  'ban', 'banned', 'hack', 'hacked', 'exploit', 'rug pull', 'sec lawsuit',
  'regulation', 'crackdown', 'bearish', 'crash', 'dump', 'liquidation',
  'bankruptcy', 'fraud', 'scam',
];

export interface NewsArticle {
  source: { id: string | null; name: string };
  author: string | null;
  title: string;
  description: string | null;
  url: string;
  urlToImage: string | null;
  publishedAt: string;
  content: string | null;
}

export interface NewsScored {
  articles: NewsArticle[];
  sentimentScore: number; // -100..+100
  bullishCount: number;
  bearishCount: number;
  coverage: 'bounded_sample';
  totalResults: number;
  observedAt: string;
}

async function fetchJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const key = getKey();
  if (!key) unavailableRead('not_configured');
  return await providerJSON(url, { signal, headers: { 'X-Api-Key': key, Accept: 'application/json' } }) as T;
}

function scoreText(text: string): { bull: number; bear: number } {
  const t = text.toLowerCase();
  let bull = 0;
  let bear = 0;
  for (const k of BULLISH_KEYWORDS) if (t.includes(k)) bull += 1;
  for (const k of BEARISH_KEYWORDS) if (t.includes(k)) bear += 1;
  return { bull, bear };
}

export async function fetchCryptoNews(query = 'bitcoin OR crypto', pageSize = 50): Promise<NewsScored> {
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) unavailableRead('invalid_payload');
  const result = await cacheGetOrSet(
    `newsapi:v2:${query}:${pageSize}`,
    async (signal) => {
      const url = `${NEWS_BASE}/everything?q=${encodeURIComponent(query)}&language=en&sortBy=publishedAt&pageSize=${pageSize}`;
      const data = await fetchJson<{ status: string; articles: NewsArticle[]; totalResults: number }>(url, signal);
      if (data?.status !== 'ok' || !Array.isArray(data.articles) || !Number.isSafeInteger(data.totalResults) || data.totalResults < data.articles.length || data.articles.length > pageSize) unavailableRead('invalid_payload');
      const articles = validateArticles(data.articles);
      let bull = 0;
      let bear = 0;
      for (const a of articles) {
        const text = `${a.title ?? ''} ${a.description ?? ''}`;
        const s = scoreText(text);
        bull += s.bull;
        bear += s.bear;
      }
      const total = bull + bear;
      const sentimentScore = total === 0 ? 0 : Math.round(((bull - bear) / total) * 100);
      return { articles, sentimentScore, bullishCount: bull, bearishCount: bear, coverage: 'bounded_sample' as const, totalResults: data.totalResults, observedAt: new Date().toISOString() };
    },
    300,
  );
  validateArticles(result.articles);
  assertFreshTimestamp(Date.parse(result.observedAt), 300_000);
  return result;
}

function validateArticles(articles: NewsArticle[]): NewsArticle[] {
  if (!Array.isArray(articles)) unavailableRead('invalid_payload');
  for (const article of articles) {
    assertText(article?.title); assertText(article.url); assertText(article.source?.name);
    if (!/^https?:\/\//.test(article.url)) unavailableRead('invalid_payload');
    assertFreshTimestamp(Date.parse(article.publishedAt), 7 * 86400_000);
  }
  return uniqueObservations(articles, article => article.url);
}
