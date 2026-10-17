import type { AgentResult } from './types';
import type { AgentSignal } from './agent-bus';

/** Narrow producer-to-bus projection; never copy model text or personal data. */
export function publicObservation(result: AgentResult, symbol: string, now = Date.now()): AgentSignal | null {
  const name = result.agent_name;
  if (!['market_data', 'technical', 'sentiment', 'onchain', 'macro', 'defi'].includes(name)) return null;
  const data = result.data;
  if (data?.available !== true || (data.error !== undefined && data.error !== null) ||
      (data.unavailable_reason !== undefined && data.unavailable_reason !== null) ||
      (data.availability !== undefined && !['available', 'partial'].includes(String(data.availability))) ||
      !Array.isArray(data.sources) || !Number.isFinite(result.score) || Math.abs(result.score) > 1 ||
      !Number.isFinite(result.confidence) || result.confidence < 0 || result.confidence > 1 ||
      !['bullish', 'bearish', 'neutral'].includes(result.signal)) return null;
  // Same directional consistency as scoring, without extending its weights or
  // excluding the existing macro/DeFi public-observation producers.
  if (result.signal === 'neutral' ? Math.abs(result.score) > 0.15
    : result.signal === 'bullish' ? result.score <= 0 : result.score >= 0) return null;
  const sources = [];
  for (const raw of data.sources) {
    if (!raw || typeof raw !== 'object' || raw.available !== true) continue;
    if (typeof raw.source !== 'string' || typeof raw.observed_at !== 'string') continue;
    const observed = Date.parse(raw.observed_at);
    if (!Number.isFinite(observed) || observed <= 0 || observed > now || new Date(observed).toISOString() !== raw.observed_at) continue;
    try {
      const url = new URL(raw.source);
      if (url.protocol !== 'https:' || url.username || url.password) continue;
    } catch { continue; }
    // Producer has not established a TTL: unknown freshness is NOT current.
    const until = raw.valid_until ?? null;
    if (until !== null && (typeof until !== 'string' || !Number.isFinite(Date.parse(until)) ||
        Date.parse(until) < observed || Date.parse(until) <= now)) continue;
    sources.push({ source: raw.source, observed_at: raw.observed_at, valid_until: until });
  }
  if (!sources.length || sources.length > 32) return null;
  return { agent: name as AgentSignal['agent'], type: `${name}_signal`, symbol,
    direction: result.signal, confidence: result.confidence, reasoning: 'Observation publique sourcée ; confiance heuristique non calibrée.', ts: now,
    data: { scope: 'global', available: true, sources, confidence_kind: 'heuristic_uncalibrated' } };
}
