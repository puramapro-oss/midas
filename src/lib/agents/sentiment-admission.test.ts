import test from 'node:test';
import assert from 'node:assert/strict';
import { admitObservations } from '../ai/scoring';

test('sentiment admission requires a scored source; unscored, stale and future headlines never vote', async t => {
  const now = Date.UTC(2026, 9, 16, 18);
  t.mock.method(Date, 'now', () => now);
  let fearGreed = false;
  let news = false;
  let model = false;
  let publishedAt = new Date(now - 3_600_000).toISOString();
  let modelCalls = 0;
  t.mock.method(globalThis, 'fetch', async () => { throw Error('NETWORK_FORBIDDEN'); });
  t.mock.module('@/lib/data/fear-greed', { namedExports: { getCurrentIndex: async () => fearGreed ? { value: 10, value_classification: 'Extreme Fear' } : null,
    fearGreedToSignal: () => ({ signal: 'neutral' }) } });
  t.mock.module('@/lib/data/newsapi', { namedExports: { fetchCryptoNews: async () => null } });
  t.mock.module('@/lib/data/reddit', { namedExports: { getCryptoSubredditPosts: async () => [{}], analyzeRedditSentiment: () => ({ score: NaN }) } });
  t.mock.module('@/lib/data/youtube', { namedExports: { getTrendingCryptoVideos: async () => [{}], analyzeYouTubeSentiment: () => ({ score: 2 }) } });
  t.mock.module('@/lib/data/google-trends', { namedExports: { fetchCryptoTrends: async () => null } });
  t.mock.module('@/lib/data/free-crypto-news', { namedExports: { coinToNewsCategory: () => 'bitcoin', fetchFreeCryptoNews: async () => news ? [{ title: 'Synthetic test observation', publishedAt }] : [] } });
  t.mock.module('@/lib/ai/claude-client', { namedExports: { askClaudeJSON: async () => {
    modelCalls++;
    if (!model) throw Error('MODEL_UNAVAILABLE');
    return { score: 0.5, confidence: 0.5, overall_sentiment: 'bullish', reasoning: 'Synthetic', key_themes: [], risk_events: [] };
  } } });
  const { analyzeSentiment } = await import('./sentiment-agent.ts');
  for (const rawNews of [false, true]) {
    news = rawNews;
    const result = await analyzeSentiment('BTC/USDT');
    assert.equal(result.data.available, false);
    assert.equal(result.confidence, 0);
    assert.equal(admitObservations([result]).length, 0);
  }
  fearGreed = true;
  assert.equal(admitObservations([await analyzeSentiment('BTC/USDT')]).length, 1);
  fearGreed = false; model = true;
  assert.equal(admitObservations([await analyzeSentiment('BTC/USDT')]).length, 1);
  const callsBeforeInvalidNews = modelCalls;
  for (const date of [now - 8 * 86400_000, now + 1, NaN]) {
    publishedAt = Number.isFinite(date) ? new Date(date).toISOString() : 'invalid';
    assert.equal(admitObservations([await analyzeSentiment('BTC/USDT')]).length, 0);
  }
  assert.equal(modelCalls, callsBeforeInvalidNews);
});
