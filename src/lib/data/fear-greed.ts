import { providerJSON, assertRecord, assertFreshTimestamp } from './provider-validation.ts';
import type { ReadOptions } from './read-transport.ts';
// =============================================================================
// MIDAS — Fear & Greed Index Provider
// Recupere l'indice Fear & Greed depuis alternative.me API
// =============================================================================

const FEAR_GREED_BASE = 'https://api.alternative.me/fng/';
const REQUEST_TIMEOUT_MS = 10000;

export interface FearGreedEntry {
  value: number;
  value_classification: 'Extreme Fear' | 'Fear' | 'Neutral' | 'Greed' | 'Extreme Greed';
  timestamp: string;
  time_until_update: string | null;
}

interface FearGreedResponse {
  name: string;
  data: Array<{
    value: string;
    value_classification: string;
    timestamp: string;
    time_until_update?: string;
  }>;
  metadata: {
    error: string | null;
  };
}

async function fetchFearGreed(params: Record<string, string>, options: ReadOptions): Promise<FearGreedResponse> {
  const url = new URL(FEAR_GREED_BASE);
  url.searchParams.set('format', 'json');
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  const body = await providerJSON(url.toString(), { ...options, timeoutMs: options.timeoutMs ?? REQUEST_TIMEOUT_MS });
  assertRecord(body); assertRecord(body.metadata);
  if (body.metadata.error !== null || !Array.isArray(body.data) || !body.data.length) throw Error('Unavailable Fear & Greed data');
  return body as unknown as FearGreedResponse;
}

function parseEntry(raw: FearGreedResponse['data'][number]): FearGreedEntry {
  assertRecord(raw);
  if (typeof raw.value !== 'string' || !/^\d{1,3}$/.test(raw.value) || Number(raw.value) > 100 ||
      !['Extreme Fear', 'Fear', 'Neutral', 'Greed', 'Extreme Greed'].includes(raw.value_classification) ||
      typeof raw.timestamp !== 'string' || !/^\d+$/.test(raw.timestamp) ||
      !Number.isSafeInteger(Number(raw.timestamp) * 1000) || Number(raw.timestamp) <= 0 || Number(raw.timestamp) * 1000 > Date.now() + 5000 ||
      (raw.time_until_update !== undefined && (typeof raw.time_until_update !== 'string' || !/^\d+$/.test(raw.time_until_update)))) throw Error('Invalid Fear & Greed entry');
  return { value: Number(raw.value), value_classification: raw.value_classification as FearGreedEntry['value_classification'],
    timestamp: raw.timestamp, time_until_update: raw.time_until_update ?? null };
}

export async function getCurrentIndex(options: ReadOptions = {}): Promise<FearGreedEntry> {
  const response = await fetchFearGreed({ limit: '1' }, options);
  if (response.data.length !== 1) throw Error('Invalid current index count');
  const entry = parseEntry(response.data[0]);
  assertFreshTimestamp(Number(entry.timestamp) * 1000, 36 * 3600000);
  return entry;
}

/** Preserves the provider's newest-first daily order, never silently sorts gaps. */
export async function getHistorical(days = 30, options: ReadOptions = {}): Promise<FearGreedEntry[]> {
  if (!Number.isInteger(days) || days < 0 || days > 5000) throw Error('Invalid historical limit');
  const response = await fetchFearGreed({ limit: String(days) }, options);
  if (days > 0 && response.data.length !== days) throw Error('Incomplete index history');
  const entries = response.data.map(parseEntry);
  assertFreshTimestamp(Number(entries[0].timestamp) * 1000, 36 * 3600000);
  for (let i = 1; i < entries.length; i++) {
    const previousDay = Math.floor(Number(entries[i - 1].timestamp) / 86400);
    if (previousDay - Math.floor(Number(entries[i].timestamp) / 86400) !== 1) throw Error('Gapped or duplicate index history');
  }
  return entries;
}

/**
 * Convertit l'indice Fear & Greed en signal de trading.
 * Extreme Fear (<20) = potentiel achat (contrarian), Extreme Greed (>80) = potentiel vente.
 */
export function fearGreedToSignal(value: number): {
  signal: 'bullish' | 'bearish' | 'neutral';
  strength: number;
  interpretation: string;
} {
  if (!Number.isInteger(value) || value < 0 || value > 100) throw Error('Invalid Fear & Greed value');
  if (value <= 15) {
    return {
      signal: 'bullish',
      strength: 0.9,
      interpretation: 'Extreme Fear - signal contrarian fortement haussier',
    };
  }
  if (value <= 25) {
    return {
      signal: 'bullish',
      strength: 0.7,
      interpretation: 'Fear - signal contrarian haussier',
    };
  }
  if (value <= 40) {
    return {
      signal: 'bullish',
      strength: 0.3,
      interpretation: 'Fear moderee - legerement haussier',
    };
  }
  if (value <= 60) {
    return {
      signal: 'neutral',
      strength: 0.1,
      interpretation: 'Marche neutre - pas de signal clair',
    };
  }
  if (value <= 75) {
    return {
      signal: 'bearish',
      strength: 0.3,
      interpretation: 'Greed moderee - legerement baissier',
    };
  }
  if (value <= 85) {
    return {
      signal: 'bearish',
      strength: 0.7,
      interpretation: 'Greed - signal contrarian baissier',
    };
  }
  return {
    signal: 'bearish',
    strength: 0.9,
    interpretation: 'Extreme Greed - signal contrarian fortement baissier',
  };
}
