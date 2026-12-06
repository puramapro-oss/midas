// =============================================================================
// MIDAS — free-crypto-news Aggregator
// Source: cryptocurrency.cv (agrégateur open source, 200+ sources). Sans clé.
// Une indisponibilité ne déclenche aucun relais ni changement de source.
// =============================================================================

import { cacheGetOrSet } from '@/lib/cache/upstash';
import { readPublicJSON } from './read-transport.ts';

const FCN_BASE = 'https://cryptocurrency.cv/api';
export interface CryptoNewsItem {
  title: string;
  link: string;
  description: string;
  source: string;
  publishedAt: string;
}

interface FcnArticle {
  title: string;
  link: string;
  description: string;
  pubDate: string;
  source: string;
}

async function fcnFetch<T>(path: string): Promise<T | null> {
  const result = await readPublicJSON(`${FCN_BASE}${path}`, { headers: { Accept: 'application/json' } });
  return result.state === 'confirmed' ? result.body as T : null;
}

/**
 * Recupere les dernieres actualites crypto (categorie optionnelle : bitcoin, defi, nft...).
 * Note : cryptocurrency.cv ne fournit pas de score de sentiment sur son offre gratuite
 * (l'endpoint /api/search avec filtre sentiment est payant via x402) — les headlines
 * servent uniquement de matiere premiere a l'analyse Claude en aval.
 */
export async function fetchFreeCryptoNews(category?: string): Promise<CryptoNewsItem[]> {
  const cacheKey = category ? `fcn:source-v2:news:${category}` : 'fcn:source-v2:news';
  return cacheGetOrSet(
    cacheKey,
    async () => {
      const path = category ? `/news?category=${encodeURIComponent(category)}&limit=30` : '/news?limit=30';
      const data = await fcnFetch<{ articles?: FcnArticle[] }>(path);
      if (Array.isArray(data?.articles) && data.articles.length > 0 && data.articles.length <= 30 &&
          data.articles.every(a => a && typeof a.title === 'string' && a.title.trim() &&
            typeof a.link === 'string' && /^https:\/\//.test(a.link) && typeof a.description === 'string' &&
            typeof a.source === 'string' && a.source.trim() && typeof a.pubDate === 'string' &&
            Number.isFinite(Date.parse(a.pubDate)) && Date.parse(a.pubDate) <= Date.now() + 5000)) {
        return data.articles.map((a) => ({
          title: a.title,
          link: a.link,
          description: a.description,
          source: a.source,
          publishedAt: a.pubDate,
        }));
      }
      return [];
    },
    300,
  );
}

/** Mappe un symbole de paire vers la categorie cryptocurrency.cv la plus pertinente (si connue). */
export function coinToNewsCategory(coin: string): string | undefined {
  const map: Record<string, string> = { BTC: 'bitcoin', ETH: 'defi', SOL: 'defi' };
  return map[coin.toUpperCase()];
}
