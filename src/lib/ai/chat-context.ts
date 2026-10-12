// Public observations only. D2=A excludes portfolio/risk personalization.
// This serialized data belongs in a user message, never in system instructions.
import { cacheGetOrSet } from '@/lib/cache/upstash';
import { getCurrentIndex } from '@/lib/data/fear-greed';
import { fetchFreeCryptoNews } from '@/lib/data/free-crypto-news';
import { getUpcomingEvents } from '@/lib/data/coinmarketcal';

async function getMarketSnapshot() {
  return cacheGetOrSet('chat-context:public-observations:v2', async () => {
    const [fg, news, events] = await Promise.allSettled([
      getCurrentIndex(), fetchFreeCryptoNews(), getUpcomingEvents(['bitcoin', 'ethereum', 'solana']),
    ]);
    const validFg = fg.status === 'fulfilled' && Number.isFinite(fg.value?.value) && fg.value.value >= 0 && fg.value.value <= 100;
    const topNews = news.status === 'fulfilled' && Array.isArray(news.value)
      ? news.value.filter(n => typeof n?.title === 'string' && n.title.trim()).slice(0, 3).map(n => ({
        title: n.title.slice(0, 2000), source: n.source ?? null, url: n.link ?? null, publishedAt: n.publishedAt ?? null,
      })) : [];
    const upcomingEvents = events.status === 'fulfilled' && Array.isArray(events.value)
      ? events.value.filter(e => typeof e?.title === 'string' && e.title.trim()).slice(0, 3).map(e => ({
        title: e.title.slice(0, 2000), eventDate: e.date_event ?? null, source: e.source ?? null,
      })) : [];
    return {
      kind: 'public_observations', collectedAt: new Date().toISOString(), cacheTtlSeconds: 300,
      fearGreed: validFg && fg.status === 'fulfilled' ? {
        status: 'available', value: fg.value.value, label: fg.value.value_classification,
        source: 'alternative.me', sourceTimestamp: fg.value.timestamp || null,
      } : { status: 'unavailable' },
      news: { status: news.status === 'rejected' ? 'unavailable' : topNews.length ? 'available' : 'empty_or_unavailable', items: topNews },
      events: { status: events.status === 'rejected' ? 'unavailable' : upcomingEvents.length ? 'available' : 'empty_or_unavailable', items: upcomingEvents },
    };
  }, 300);
}

export async function buildLiveContext(): Promise<string> {
  try {
    return JSON.stringify(await getMarketSnapshot());
  } catch {
    return JSON.stringify({ kind: 'public_observations', status: 'unavailable', collectedAt: new Date().toISOString() });
  }
}
