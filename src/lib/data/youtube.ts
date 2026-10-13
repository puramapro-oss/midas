// =============================================================================
// MIDAS — YouTube Trending Crypto Provider
// Recupere les videos crypto tendances via YouTube Data API v3
// =============================================================================

import { providerJSON, assertText, assertDecimal, assertFreshTimestamp, unavailableRead, uniqueObservations } from './provider-validation';

const YOUTUBE_BASE = 'https://www.googleapis.com/youtube/v3';

const DEFAULT_MAX_RESULTS = 20;

export interface CryptoVideo {
  id: string;
  title: string;
  channel_name: string;
  channel_id: string;
  published_at: string;
  view_count: number;
  like_count: number;
  comment_count: number;
  description_excerpt: string;
  thumbnail_url: string;
}

interface YouTubeSearchItem {
  id: { videoId: string };
  snippet: {
    title: string;
    channelTitle: string;
    channelId: string;
    publishedAt: string;
    description: string;
    thumbnails: {
      medium?: { url: string };
      default?: { url: string };
    };
  };
}

interface YouTubeSearchResponse {
  items: YouTubeSearchItem[];
  pageInfo: { totalResults: number; resultsPerPage: number };
}

interface YouTubeVideoStatsItem {
  id: string;
  statistics: {
    viewCount: string;
    likeCount: string;
    commentCount: string;
  };
}

interface YouTubeVideoStatsResponse {
  items: YouTubeVideoStatsItem[];
}

function getApiKey(): string {
  const key = process.env.YOUTUBE_API_KEY;
  if (!key) {
    unavailableRead('not_configured');
  }
  return key;
}

async function fetchYouTube<T>(
  endpoint: string,
  params: Record<string, string>
): Promise<T> {
  const url = new URL(`${YOUTUBE_BASE}${endpoint}`);
  url.searchParams.set('key', getApiKey());

  Object.entries(params).forEach(([key, value]) => {
    url.searchParams.set(key, value);
  });

  return await providerJSON(url.toString(), { headers: { Accept: 'application/json' } }) as T;
}

/**
 * Recupere les videos crypto tendances depuis YouTube.
 * Échantillon borné de la première page, pas un inventaire exhaustif. Une panne rejette.
 * @param query - Terme de recherche (defaut: 'crypto trading analysis')
 * @param maxResults - Nombre max de resultats (defaut: 20)
 */
export async function getTrendingCryptoVideos(
  query: string = 'crypto trading analysis',
  maxResults: number = DEFAULT_MAX_RESULTS
): Promise<CryptoVideo[]> {
  if (!Number.isInteger(maxResults) || maxResults < 1 || maxResults > 50) unavailableRead('invalid_payload');
  const publishedAfter = new Date(Date.now() - 7 * 86400_000).toISOString();
  const searchData = await fetchYouTube<YouTubeSearchResponse>('/search', {
    part: 'snippet', q: query, type: 'video', order: 'viewCount',
    maxResults: String(maxResults), publishedAfter, relevanceLanguage: 'en', videoDuration: 'medium',
  });
  if (!Array.isArray(searchData?.items) || searchData.items.length > maxResults ||
      !Number.isSafeInteger(searchData.pageInfo?.totalResults) || searchData.pageInfo.totalResults < searchData.items.length) unavailableRead('invalid_payload');
  const items = uniqueObservations(searchData.items, item => item?.id?.videoId);
  for (const item of items) {
    assertText(item.snippet?.title); assertText(item.snippet.channelId);
    if (typeof item.snippet.description !== 'string') unavailableRead('invalid_payload');
    assertFreshTimestamp(Date.parse(item.snippet.publishedAt), 7 * 86400_000);
  }
  if (!items.length) return [];
  const statsData = await fetchYouTube<YouTubeVideoStatsResponse>('/videos', { part: 'statistics', id: items.map(item => item.id.videoId).join(',') });
  if (!Array.isArray(statsData?.items)) unavailableRead('invalid_payload');
  const statsItems = uniqueObservations(statsData.items, item => item?.id);
  if (statsItems.some(row => !items.some(item => item.id.videoId === row.id))) unavailableRead('invalid_payload');
  const statsMap = new Map(statsItems.map(item => [item.id, item]));
  const count = (value: unknown) => {
    assertDecimal(value);
    const number = Number(value);
    if (!Number.isSafeInteger(number)) unavailableRead('invalid_payload');
    return number;
  };
  return items.map((item): CryptoVideo => {
    const stats = statsMap.get(item.id.videoId)?.statistics;
    if (!stats) unavailableRead('incomplete_result', 'unknown');
    // Disabled/missing counters are unknown, never fabricated as zero.
    return {
      id: item.id.videoId, title: item.snippet.title,
      channel_name: item.snippet.channelTitle, channel_id: item.snippet.channelId,
      published_at: item.snippet.publishedAt, view_count: count(stats.viewCount),
      like_count: count(stats.likeCount), comment_count: count(stats.commentCount),
      description_excerpt: item.snippet.description.slice(0, 300),
      thumbnail_url: item.snippet.thumbnails?.medium?.url ?? item.snippet.thumbnails?.default?.url ?? '',
    };
  });
}

/**
 * Analyse le sentiment des videos YouTube crypto.
 * Un ratio views/likes eleve + commentaires = engagement fort.
 */
export function analyzeYouTubeSentiment(videos: CryptoVideo[]): {
  score: number;
  total_views: number;
  total_engagement: number;
  bullish_titles: number;
  bearish_titles: number;
  trending_topics: string[];
} {
  if (videos.length === 0) {
    return {
      score: 0,
      total_views: 0,
      total_engagement: 0,
      bullish_titles: 0,
      bearish_titles: 0,
      trending_topics: [],
    };
  }

  const bullishKeywords = [
    'bull', 'moon', 'pump', 'buy', 'long', 'breakout',
    'rally', 'surge', '100x', 'millionaire', 'bullish',
    'altseason', 'parabolic', 'explosion',
  ];

  const bearishKeywords = [
    'bear', 'crash', 'dump', 'sell', 'short', 'scam',
    'bubble', 'warning', 'collapse', 'bearish', 'fear',
    'correction', 'dead', 'panic',
  ];

  let bullishTitles = 0;
  let bearishTitles = 0;
  let totalViews = 0;
  let totalEngagement = 0;
  let weightedScore = 0;
  const topicCounts: Record<string, number> = {};

  for (const video of videos) {
    const titleLower = video.title.toLowerCase();
    const engagement = video.view_count + video.like_count * 10 + video.comment_count * 5;
    const weight = Math.log10(Math.max(10, engagement));

    totalViews += video.view_count;
    totalEngagement += engagement;

    const bullishHits = bullishKeywords.filter((kw) => titleLower.includes(kw)).length;
    const bearishHits = bearishKeywords.filter((kw) => titleLower.includes(kw)).length;

    if (bullishHits > bearishHits) {
      bullishTitles++;
      weightedScore += weight;
    } else if (bearishHits > bullishHits) {
      bearishTitles++;
      weightedScore -= weight;
    }

    const coinMatches = titleLower.match(
      /\b(btc|bitcoin|eth|ethereum|sol|solana|xrp|ada|bnb|avax|cardano|polkadot)\b/g
    );
    if (coinMatches) {
      for (const coin of coinMatches) {
        const normalized = coin.toUpperCase();
        topicCounts[normalized] = (topicCounts[normalized] ?? 0) + 1;
      }
    }
  }

  const maxWeight = videos.length * Math.log10(Math.max(10, totalEngagement / videos.length));
  const normalizedScore =
    maxWeight > 0 ? Math.max(-1, Math.min(1, weightedScore / maxWeight)) : 0;

  const trendingTopics = Object.entries(topicCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([topic]) => topic);

  return {
    score: normalizedScore,
    total_views: totalViews,
    total_engagement: totalEngagement,
    bullish_titles: bullishTitles,
    bearish_titles: bearishTitles,
    trending_topics: trendingTopics,
  };
}
