import test from 'node:test';
import assert from 'node:assert/strict';

test('real legacy readers refused: no synthetic neutral confidence and no model invocation', async t => {
  for (const name of ['NEWSAPI_API_KEY', 'YOUTUBE_API_KEY']) process.env[name] = 'synthetic-test-only';
  t.mock.module('@/lib/cache/upstash', { exports: { cacheGetOrSet: async (_key: string, load: (signal: AbortSignal) => unknown) => load(new AbortController().signal) } });
  t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 403 }));
  t.mock.module('@/lib/data/fear-greed', { exports: { getCurrentIndex: async () => { throw Error('unavailable'); }, fearGreedToSignal: () => ({ score: 0 }) } });
  t.mock.module('@/lib/data/free-crypto-news', { exports: { fetchFreeCryptoNews: async () => { throw Error('unavailable'); }, coinToNewsCategory: () => 'bitcoin' } });
  let modelCalls = 0;
  t.mock.module('@/lib/ai/claude-client', { exports: { askClaudeJSON: async () => { modelCalls++; throw Error('must not call'); } } });
  const { analyzeSentiment } = await import('./sentiment-agent.ts');
  const value = await analyzeSentiment('BTC/USDT');
  assert.equal(value.confidence, 0); assert.equal(value.score, 0); assert.equal(value.data.availability, 'unavailable'); assert.equal(modelCalls, 0);
  for (const key of ['newsapi', 'reddit', 'youtube', 'trends']) {
    const evidence = (value.data.source_failures as Record<string, { state: string; status: number | null }>)[key];
    assert.equal(evidence.state, 'failed'); assert.equal(evidence.status, 403);
  }
});
