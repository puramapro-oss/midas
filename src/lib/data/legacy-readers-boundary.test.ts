import test from 'node:test';
import assert from 'node:assert/strict';
import type { ProviderReadError } from './provider-validation.ts';

// Actual readers + actual bounded GET transport; only cache and HTTP edge are fixtures.
test('T5 legacy readers: refusal, unknown, schema, freshness, identity and coverage', async t => {
  t.mock.module('@/lib/cache/upstash', { namedExports: { cacheGetOrSet: async (_key: string, load: (signal: AbortSignal) => unknown) => load(new AbortController().signal) } });
  for (const key of ['DUNE_API_KEY', 'NEWSAPI_API_KEY', 'YOUTUBE_API_KEY', 'WHALE_ALERT_API_KEY']) { process.env[key] = 'synthetic-reader-test'; t.after(() => { delete process.env[key]; }); }
  let responder: (url: URL) => Response = () => Response.json({});
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request) => { calls++; return responder(new URL(typeof input === 'string' || input instanceof URL ? input : input.url)); });
  const p = await import('./coinpaprika.ts');
  const d = await import('./dune.ts');
  const n = await import('./newsapi.ts');
  const g = await import('./google-trends.ts');
  const r = await import('./reddit.ts');
  const y = await import('./youtube.ts');
  const w = await import('./whale-alert.ts');
  const c = await import('./coinmarketcal.ts');
  const readers = [() => p.fetchTickers(), () => d.fetchDuneResults(1), () => n.fetchCryptoNews(), () => g.fetchCryptoTrends(), () => r.getHotPosts('bitcoin'), () => y.getTrendingCryptoVideos()];
  for (const status of [403, 202]) await t.test(`all active readers preserve HTTP ${status}`, async () => {
    responder = () => new Response(null, { status });
    for (const read of readers) await assert.rejects(read(), (error: ProviderReadError) => error.state === (status === 202 ? 'unknown' : 'failed') && error.status === status);
  });
  await t.test('invalid JSON is never a successful empty sample', async () => {
    responder = () => new Response('{');
    for (const read of readers) await assert.rejects(read(), /malformed_json/);
  });
  await t.test('retired calendar does not call a provider or claim no events', async () => {
    const before = calls; await assert.rejects(c.getUpcomingEvents(['BTC']), /retired_endpoint/); assert.equal(calls, before);
  });
  const ticker = { id: 'btc-bitcoin', name: 'Bitcoin', symbol: 'BTC', rank: 1, circulating_supply: 1, last_updated: new Date().toISOString(), quotes: { USD: { price: 100, volume_24h: 10, market_cap: 1000 } } };
  await t.test('Paprika exact duplicate coalesces, conflict/stale/wrong association rejects', async () => {
    responder = () => Response.json([ticker, ticker]); assert.equal((await p.fetchTickers()).length, 1);
    for (const other of [{ ...ticker, symbol: 'ETH' }, { ...ticker, last_updated: '2000-01-01' }, { ...ticker, quotes: { USD: { price: -1 } } }]) {
      responder = () => Response.json([ticker, other]); await assert.rejects(p.fetchTickers());
    }
    responder = () => Response.json(ticker); await assert.rejects(p.fetchTickerById('eth-ethereum'));
  });
  await t.test('Dune pending/partial/association/freshness are not completed full results', async () => {
    responder = () => Response.json({ query_id: 1, execution_id: 'synthetic', state: 'QUERY_STATE_EXECUTING' });
    await assert.rejects(d.fetchDuneResults(1), (e: ProviderReadError) => e.state === 'unknown');
    const done = { query_id: 1, execution_id: 'synthetic', state: 'QUERY_STATE_COMPLETED', execution_ended_at: new Date().toISOString(), result: { rows: [{ value: 1 }], metadata: { row_count: 1, column_names: ['value'] } } };
    responder = () => Response.json(done); assert.equal((await d.fetchDuneResults(1))?.coverage, 'complete');
    responder = () => Response.json({ ...done, next_offset: 1 }); assert.equal((await d.fetchDuneResults(1))?.coverage, 'partial');
    for (const data of [{ ...done, query_id: 2 }, { ...done, execution_ended_at: '2000-01-01' }, { ...done, result: { ...done.result, metadata: { row_count: 2, column_names: ['value'] } } }]) { responder = () => Response.json(data); await assert.rejects(d.fetchDuneResults(1)); }
    await assert.rejects(d.fetchDuneResults(1, NaN));
  });
  const article = { title: 'Bitcoin rally', description: null, url: 'https://example.invalid/article', publishedAt: new Date().toISOString(), source: { name: 'Synthetic' } };
  await t.test('News: bounded sample, exact duplicates, no stale or provider error sentiment', async () => {
    responder = () => Response.json({ status: 'ok', articles: [article, article], totalResults: 100 });
    const data = await n.fetchCryptoNews(); assert.equal(data.articles.length, 1); assert.equal(data.coverage, 'bounded_sample'); assert.equal(data.totalResults, 100);
    for (const data of [{ status: 'error', articles: [], totalResults: 0 }, { status: 'ok', articles: [{ ...article, publishedAt: '2000-01-01' }], totalResults: 1 }]) { responder = () => Response.json(data); await assert.rejects(n.fetchCryptoNews()); }
  });
  await t.test('Trends: XSSI decoding and one shared read, genuine absent sample vs unavailable', async () => {
    const data = { default: { trendingSearchesDays: [{ date: new Date().toISOString().slice(0, 10).replaceAll('-', ''), trendingSearches: [{ title: { query: 'Bitcoin rally' } }] }] } };
    responder = () => new Response(")]}'\n" + JSON.stringify(data)); const before = calls;
    const value = await g.fetchCryptoTrends(); assert.equal(calls - before, 1); assert.equal(value.bitcoin, 100); assert.equal(value.ethereum, 0); assert.equal(value.coverage, 'daily_trends_sample');
    responder = () => Response.json({ default: { trendingSearchesDays: [] } }); await assert.rejects(g.fetchCryptoTrends());
  });
  await t.test('Reddit: bounded sample, identity collision, invalid ratio, no partial subreddit success', async () => {
    const post = { data: { id: 'synthetic-post', title: 'Bitcoin rally', subreddit: 'bitcoin', score: 2, num_comments: 1, upvote_ratio: 0.8, created_utc: Math.floor(Date.now() / 1000), selftext: '', stickied: false } };
    responder = () => Response.json({ data: { children: [post, post], after: 'next-page' } }); assert.equal((await r.getHotPosts('bitcoin')).length, 1);
    responder = () => Response.json({ data: { children: [{ data: { ...post.data, upvote_ratio: 2 } }], after: null } }); await assert.rejects(r.getHotPosts('bitcoin'));
    responder = url => url.pathname.includes('ethereum') ? new Response(null, { status: 403 }) : Response.json({ data: { children: [post], after: null } }); await assert.rejects(r.getCryptoSubredditPosts(['bitcoin', 'ethereum']));
  });
  await t.test('YouTube: no missing-statistics zero, no incorrect video association or invalid count', async () => {
    const search = { items: [{ id: { videoId: 'video1' }, snippet: { title: 'BTC', channelTitle: 'Synthetic', channelId: 'channel1', publishedAt: new Date().toISOString(), description: '', thumbnails: {} } }], pageInfo: { totalResults: 1, resultsPerPage: 1 } };
    let stats: unknown = { items: [{ id: 'video1', statistics: { viewCount: '10', likeCount: '1', commentCount: '0' } }] };
    responder = url => Response.json(url.pathname.endsWith('/search') ? search : stats);
    assert.equal((await y.getTrendingCryptoVideos())[0].view_count, 10);
    for (const items of [[], [{ id: 'other', statistics: {} }], [{ id: 'video1', statistics: { viewCount: '-1', likeCount: '0', commentCount: '0' } }]]) { stats = { items }; await assert.rejects(y.getTrendingCryptoVideos()); }
  });
  await t.test('Whale: unqualified contract refuses with absent, placeholder or synthetic credentials', async () => {
    responder = () => { throw new Error('Whale guard must run before HTTP'); };
    const before = calls;
    for (const key of [undefined, 'YOUR_API_KEY', 'synthetic-reader-test']) {
      if (key === undefined) delete process.env.WHALE_ALERT_API_KEY;
      else process.env.WHALE_ALERT_API_KEY = key;
      for (const minimum of [undefined, 0, 250_000]) {
        await assert.rejects(w.getRecentTransactions(minimum), (e: ProviderReadError) => {
          assert.equal(e.message, 'Provider read failed: contract_not_requalified');
          assert.equal(e.state, 'failed'); assert.equal(e.status, 0);
          assert.deepEqual(e.phases, ['failed']); assert.equal(e.retryAfterMs, undefined);
          return true;
        });
      }
    }
    assert.equal(calls, before);
  });
  await t.test('Whale: local flow analysis still deduplicates and rejects invalid observations', () => {
    const tx = { id: '1', hash: 'synthetic', blockchain: 'bitcoin', symbol: 'btc', transaction_type: 'transfer' as const,
      from_address: 'synthetic-from', from_owner: '', from_owner_type: 'unknown' as const,
      to_address: 'synthetic-to', to_owner: 'Synthetic exchange', to_owner_type: 'exchange' as const,
      timestamp: Math.floor(Date.now() / 1000), amount: 1, amount_usd: 100000 };
    const result = w.analyzeExchangeFlows([tx, tx]);
    assert.equal(result.transaction_count, 1); assert.equal(result.inflows_usd, 100000);
    assert.throws(() => w.analyzeExchangeFlows([tx, { ...tx, amount_usd: 200000 }]));
    assert.throws(() => w.analyzeExchangeFlows([{ ...tx, amount_usd: -1 }]));
    assert.throws(() => w.analyzeExchangeFlows([{ ...tx, timestamp: 1 }]));
  });
  await t.test('429 cooldown is shared, never retried immediately or called success', async () => {
    responder = () => new Response(null, { status: 429, headers: { 'Retry-After': '60' } });
    for (const read of readers) { const before = calls; await assert.rejects(read(), (e: ProviderReadError) => e.state === 'failed' && e.retryAfterMs === 60000); await assert.rejects(read(), /provider_cooldown/); assert.equal(calls - before, 1); }
  });
});
