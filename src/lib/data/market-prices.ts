import { readPublicJSON, type ReadOptions } from './read-transport.ts';

export interface IndicativePrice {
  usd: number;
  usd_24h_change: number;
  usd_24h_vol: number;
  last_updated_at: number;
}

/** Explicit USD observations. Never an exchange pair, quote, or executable fill. */
export async function fetchMarketPrices(ids: string[], options: ReadOptions = {}) {
  if (!ids.length || ids.length > 100 || new Set(ids).size !== ids.length || ids.some(id => !/^[a-z0-9-]{1,80}$/.test(id))) {
    throw new Error('Invalid coin identifiers');
  }
  const query = new URLSearchParams({ ids: ids.join(','), vs_currencies: 'usd', include_24hr_change: 'true',
    include_24hr_vol: 'true', include_last_updated_at: 'true' });
  const result = await readPublicJSON(`https://api.coingecko.com/api/v3/simple/price?${query}`, options);
  const base = { source: 'coingecko' as const, currency: 'USD' as const, indicative: true as const,
    fetched_at: result.completed_at, request_started_at: result.started_at, read: { ...result, body: undefined } };
  const unavailable = (reason: string) => ({ ...base, prices: null, unavailable_reason: reason,
    read: result.state === 'confirmed' ? { ...base.read, state: 'failed' as const, reason, phases: [...result.phases.filter(p => p !== 'confirmed'), 'failed' as const] } : base.read });
  if (result.state !== 'confirmed') return unavailable(result.reason ?? 'unavailable');
  if (!result.body || typeof result.body !== 'object' || Array.isArray(result.body)) return unavailable('invalid_prices');
  const raw = result.body as Record<string, unknown>;
  const prices: Record<string, IndicativePrice> = {};
  for (const id of ids) {
    const row = raw[id] as Partial<IndicativePrice> | null;
    if (!row || typeof row !== 'object' || typeof row.usd !== 'number' || !Number.isFinite(row.usd) || row.usd <= 0 ||
        typeof row.usd_24h_change !== 'number' || !Number.isFinite(row.usd_24h_change) ||
        typeof row.usd_24h_vol !== 'number' || !Number.isFinite(row.usd_24h_vol) || row.usd_24h_vol < 0 ||
        !Number.isSafeInteger(row.last_updated_at) || row.last_updated_at! * 1000 > Date.now() + 5000 ||
        row.last_updated_at! * 1000 < Date.now() - 300_000) return unavailable('invalid_or_stale_prices');
    prices[id] = { usd: row.usd, usd_24h_change: row.usd_24h_change, usd_24h_vol: row.usd_24h_vol,
      last_updated_at: row.last_updated_at! };
  }
  return { ...base, prices, unavailable_reason: undefined };
}
