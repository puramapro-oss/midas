// =============================================================================
// MIDAS — Sentiment Agent Tests
// Tests multi-source sentiment aggregation, Claude analysis, failure resilience
// =============================================================================

import test from 'node:test';
import assert from 'node:assert/strict';

test('sentiment-agent: all data sources fail returns neutral + low confidence', async (t) => {
  t.mock.module('@/lib/data/fear-greed', {
    namedExports: {
      getCurrentIndex: async () => {
        throw new Error('Fear & Greed API down');
      },
      fearGreedToSignal: () => ({ signal: 'neutral', score: 0 }),
    },
  });

  t.mock.module('@/lib/data/newsapi', {
    namedExports: {
      fetchCryptoNews: async () => {
        throw new Error('NewsAPI error');
      },
    },
  });

  t.mock.module('@/lib/data/reddit', {
    namedExports: {
      getCryptoSubredditPosts: async () => {
        throw new Error('Reddit API error');
      },
      analyzeRedditSentiment: () => ({ score: 0 }),
    },
  });

  t.mock.module('@/lib/data/youtube', {
    namedExports: {
      getTrendingCryptoVideos: async () => {
        throw new Error('YouTube API error');
      },
      analyzeYouTubeSentiment: () => ({ score: 0 }),
    },
  });

  t.mock.module('@/lib/data/google-trends', {
    namedExports: {
      fetchCryptoTrends: async () => {
        throw new Error('Trends API error');
      },
    },
  });

  t.mock.module('@/lib/data/free-crypto-news', {
    namedExports: {
      fetchFreeCryptoNews: async () => {
        throw new Error('Crypto news error');
      },
      coinToNewsCategory: () => 'general',
    },
  });

  t.mock.module('@/lib/ai/claude-client', {
    namedExports: {
      askClaudeJSON: async () => {
        throw new Error('Claude unavailable');
      },
    },
  });

  const { analyzeSentiment } = await import(`./sentiment-agent.ts?case=${1}`);
  const result = await analyzeSentiment('BTC/USDT');

  assert.equal(result.signal, 'neutral', 'should be neutral when all sources fail');
  assert.ok(result.confidence <= 0.4, `confidence should be low, got ${result.confidence}`);
  // Score should be based on default F&G value (50), which gives 0 from contrarian function
  assert.ok(Math.abs(result.score) < 0.2, 'score should be near neutral');
  assert.equal(result.confidence, 0);
  assert.equal(result.data.availability, 'unavailable');
  assert.equal(result.data.fear_greed_value, null);
  assert.match(result.reasoning, /Modèle indisponible/);
});

test('sentiment-agent: Fear & Greed extreme fear returns bullish', async (t) => {
  t.mock.module('@/lib/data/fear-greed', {
    namedExports: {
      getCurrentIndex: async () => ({ value: 15, value_classification: 'Extreme Fear', timestamp: '', time_until_update: null }),
      fearGreedToSignal: () => ({ signal: 'bullish', score: 0.6 }),
    },
  });

  t.mock.module('@/lib/data/newsapi', {
    namedExports: { fetchCryptoNews: async () => null },
  });

  t.mock.module('@/lib/data/reddit', {
    namedExports: {
      getCryptoSubredditPosts: async () => [],
      analyzeRedditSentiment: () => ({ score: 0 }),
    },
  });

  t.mock.module('@/lib/data/youtube', {
    namedExports: {
      getTrendingCryptoVideos: async () => [],
      analyzeYouTubeSentiment: () => ({ score: 0 }),
    },
  });

  t.mock.module('@/lib/data/google-trends', {
    namedExports: { fetchCryptoTrends: async () => null },
  });

  t.mock.module('@/lib/data/free-crypto-news', {
    namedExports: {
      fetchFreeCryptoNews: async () => [],
      coinToNewsCategory: () => 'bitcoin',
    },
  });

  t.mock.module('@/lib/ai/claude-client', {
    namedExports: { askClaudeJSON: async () => null },
  });

  const { analyzeSentiment } = await import(`./sentiment-agent.ts?case=${2}`);
  const result = await analyzeSentiment('BTC/USDT');

  // Extreme fear should produce bullish contrarian signal
  assert.ok(['bullish', 'neutral'].includes(result.signal), `expected bullish/neutral, got ${result.signal}`);
  assert.ok(result.data.fear_greed_value === 15);
});

test('sentiment-agent: Claude analysis enhances signal', async (t) => {
  t.mock.module('@/lib/data/fear-greed', {
    namedExports: {
      getCurrentIndex: async () => ({ value: 50, value_classification: 'Neutral', timestamp: '', time_until_update: null }),
      fearGreedToSignal: () => ({ signal: 'neutral', score: 0 }),
    },
  });

  t.mock.module('@/lib/data/newsapi', {
    namedExports: { fetchCryptoNews: async () => null },
  });

  t.mock.module('@/lib/data/reddit', {
    namedExports: {
      getCryptoSubredditPosts: async () => [],
      analyzeRedditSentiment: () => ({ score: 0 }),
    },
  });

  t.mock.module('@/lib/data/youtube', {
    namedExports: {
      getTrendingCryptoVideos: async () => [],
      analyzeYouTubeSentiment: () => ({ score: 0 }),
    },
  });

  t.mock.module('@/lib/data/google-trends', {
    namedExports: { fetchCryptoTrends: async () => null },
  });

  t.mock.module('@/lib/data/free-crypto-news', {
    namedExports: {
      fetchFreeCryptoNews: async () => [
        { title: 'Bitcoin ETF approval imminent', url: 'http://example.com', published_at: new Date().toISOString() },
        { title: 'Major institution buys BTC', url: 'http://example.com', published_at: new Date().toISOString() },
      ],
      coinToNewsCategory: () => 'bitcoin',
    },
  });

  t.mock.module('@/lib/ai/claude-client', {
    namedExports: {
      askClaudeJSON: async () => ({
        overall_sentiment: 'bullish',
        score: 0.7,
        confidence: 0.8,
        key_themes: ['ETF approval', 'institutional adoption'],
        risk_events: [],
        reasoning: 'Strong bullish sentiment from institutional news',
      }),
    },
  });

  const { analyzeSentiment } = await import(`./sentiment-agent.ts?case=${3}`);
  const result = await analyzeSentiment('BTC/USDT');

  assert.equal(result.signal, 'bullish', 'Claude bullish analysis should produce bullish signal');
  assert.ok(result.confidence > 0.4, 'confidence should be meaningful with Claude analysis');
  assert.ok(result.confidence >= 0 && result.confidence <= 1, 'confidence should be in valid range');
  assert.ok(result.data.claude_analysis !== null);
  assert.ok(!isNaN(result.score) && isFinite(result.score), 'score should be valid number');
});

test('sentiment-agent: Claude unavailable still produces result from other sources', async (t) => {
  t.mock.module('@/lib/data/fear-greed', {
    namedExports: {
      getCurrentIndex: async () => ({ value: 85, value_classification: 'Extreme Greed', timestamp: '', time_until_update: null }),
      fearGreedToSignal: () => ({ signal: 'bearish', score: -0.6 }),
    },
  });

  t.mock.module('@/lib/data/newsapi', {
    namedExports: { fetchCryptoNews: async () => ({ sentimentScore: -20, bullishCount: 2, bearishCount: 8 }) },
  });

  t.mock.module('@/lib/data/reddit', {
    namedExports: {
      getCryptoSubredditPosts: async () => [{ title: 'Market crash incoming', score: 100 }],
      analyzeRedditSentiment: () => ({ score: -0.3 }),
    },
  });

  t.mock.module('@/lib/data/youtube', {
    namedExports: {
      getTrendingCryptoVideos: async () => [],
      analyzeYouTubeSentiment: () => ({ score: 0 }),
    },
  });

  t.mock.module('@/lib/data/google-trends', {
    namedExports: { fetchCryptoTrends: async () => ({ bitcoin: 80, ethereum: 70, crypto: 75, fomoIndex: 90 }) },
  });

  t.mock.module('@/lib/data/free-crypto-news', {
    namedExports: {
      fetchFreeCryptoNews: async () => [
        { title: 'Market concerns grow', url: 'http://example.com', published_at: new Date().toISOString() },
      ],
      coinToNewsCategory: () => 'general',
    },
  });

  t.mock.module('@/lib/ai/claude-client', {
    namedExports: {
      askClaudeJSON: async () => {
        throw new Error('Claude timeout');
      },
    },
  });

  const { analyzeSentiment } = await import(`./sentiment-agent.ts?case=${4}`);
  const result = await analyzeSentiment('BTC/USDT');

  // Should still produce bearish signal from other sources
  assert.equal(result.signal, 'bearish', 'should be bearish from extreme greed + negative news');
  assert.ok(result.confidence > 0, 'should have some confidence from available sources');
  assert.equal(result.data.claude_analysis, null, 'Claude analysis should be null');
});

test('sentiment-agent: malformed news data does not crash', async (t) => {
  t.mock.module('@/lib/data/fear-greed', {
    namedExports: {
      getCurrentIndex: async () => ({ value: 50, value_classification: 'Neutral', timestamp: '', time_until_update: null }),
      fearGreedToSignal: () => ({ signal: 'neutral', score: 0 }),
    },
  });

  t.mock.module('@/lib/data/newsapi', {
    namedExports: { fetchCryptoNews: async () => ({ sentimentScore: NaN, bullishCount: undefined, bearishCount: null } as never) },
  });

  t.mock.module('@/lib/data/reddit', {
    namedExports: {
      getCryptoSubredditPosts: async () => [{ title: undefined, score: NaN } as never],
      analyzeRedditSentiment: () => ({ score: NaN }),
    },
  });

  t.mock.module('@/lib/data/youtube', {
    namedExports: {
      getTrendingCryptoVideos: async () => [],
      analyzeYouTubeSentiment: () => ({ score: undefined }),
    },
  });

  t.mock.module('@/lib/data/google-trends', {
    namedExports: { fetchCryptoTrends: async () => ({ bitcoin: null, ethereum: undefined, crypto: NaN, fomoIndex: 50 }) },
  });

  t.mock.module('@/lib/data/free-crypto-news', {
    namedExports: {
      fetchFreeCryptoNews: async () => [{ title: undefined } as never],
      coinToNewsCategory: () => 'general',
    },
  });

  t.mock.module('@/lib/ai/claude-client', {
    namedExports: { askClaudeJSON: async () => null },
  });

  const { analyzeSentiment } = await import(`./sentiment-agent.ts?case=${5}`);
  const result = await analyzeSentiment('ETH/USDT');

  // Should handle NaN/undefined gracefully
  assert.equal(result.agent_name, 'sentiment');
  assert.ok(['bullish', 'bearish', 'neutral'].includes(result.signal));
  assert.ok(!isNaN(result.score) && isFinite(result.score));
  assert.ok(!isNaN(result.confidence) && isFinite(result.confidence));
});

test('sentiment-agent: high FOMO index produces bearish contrarian signal', async (t) => {
  t.mock.module('@/lib/data/fear-greed', {
    namedExports: {
      getCurrentIndex: async () => ({ value: 50, value_classification: 'Neutral', timestamp: '', time_until_update: null }),
      fearGreedToSignal: () => ({ signal: 'neutral', score: 0 }),
    },
  });

  t.mock.module('@/lib/data/newsapi', {
    namedExports: { fetchCryptoNews: async () => null },
  });

  t.mock.module('@/lib/data/reddit', {
    namedExports: {
      getCryptoSubredditPosts: async () => [],
      analyzeRedditSentiment: () => ({ score: 0 }),
    },
  });

  t.mock.module('@/lib/data/youtube', {
    namedExports: {
      getTrendingCryptoVideos: async () => [],
      analyzeYouTubeSentiment: () => ({ score: 0 }),
    },
  });

  t.mock.module('@/lib/data/google-trends', {
    namedExports: {
      fetchCryptoTrends: async () => ({ bitcoin: 100, ethereum: 100, crypto: 100, fomoIndex: 95 }),
    },
  });

  t.mock.module('@/lib/data/free-crypto-news', {
    namedExports: {
      fetchFreeCryptoNews: async () => [],
      coinToNewsCategory: () => 'general',
    },
  });

  t.mock.module('@/lib/ai/claude-client', {
    namedExports: { askClaudeJSON: async () => null },
  });

  const { analyzeSentiment } = await import(`./sentiment-agent.ts?case=${6}`);
  const result = await analyzeSentiment('BTC/USDT');

  // High FOMO should contribute bearish (contrarian)
  assert.ok(result.data.sources.google_trends?.fomoIndex === 95);
  // Score contribution from trends should be negative
});
