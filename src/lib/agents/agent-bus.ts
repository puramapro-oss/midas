// =============================================================================
// MIDAS — Agent Bus
// Registre Redis (Upstash REST) pour heartbeats, signaux et statut des agents.
// Compatible serverless : pas de pub/sub temps réel, mais clés TTL + listes.
// =============================================================================

import { redis } from '@/lib/cache/upstash';

export const AGENT_NAMES = [
  'master',
  'market_data',
  'technical',
  'sentiment',
  'onchain',
  'calendar',
  'pattern',
  'macro',
  'defi',
  'risk',
  'memory',
  'execution',
] as const;

export type AgentName = (typeof AGENT_NAMES)[number];

export interface AgentHeartbeat {
  name: AgentName;
  status: 'running' | 'stopped' | 'error' | 'safe_mode';
  last_beat_ms: number;
  last_error?: string | null;
  metrics?: Record<string, number | string | null>;
}

export interface AgentSignal {
  agent: AgentName;
  type: string;
  symbol?: string;
  direction: 'bullish' | 'bearish' | 'neutral';
  confidence: number;
  reasoning: string;
  data?: Record<string, unknown>;
  ts: number;
}

const HB_KEY = (n: AgentName) => `agent:hb:${n}`;
const HB_TTL = 60; // seconds
const SIGNAL_LIST = 'agent:signals';
const SIGNAL_MAX = 200;

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const keysOnly = (v: Record<string, unknown>, keys: string[]) => Object.keys(v).every(k => keys.includes(k));
const isAgent = (v: unknown): v is AgentName => typeof v === 'string' && (AGENT_NAMES as readonly string[]).includes(v);
const isTimestamp = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0 && v <= Date.now();
const isoTime = (v: unknown): number | null => {
  if (typeof v !== 'string') return null;
  const n = Date.parse(v);
  return Number.isFinite(n) && n > 0 && new Date(n).toISOString() === v ? n : null;
};

function validHeartbeat(v: unknown): v is AgentHeartbeat {
  if (!isRecord(v) || !keysOnly(v, ['name', 'status', 'last_beat_ms', 'last_error', 'metrics']) || !isAgent(v.name) ||
      (typeof v.status !== 'string' || !['running', 'stopped', 'error', 'safe_mode'].includes(v.status)) || !isTimestamp(v.last_beat_ms)) return false;
  if (v.last_error !== undefined && v.last_error !== null && typeof v.last_error !== 'string') return false;
  if (v.metrics !== undefined && (!isRecord(v.metrics) || !Object.values(v.metrics).every(x =>
    x === null || typeof x === 'string' || (typeof x === 'number' && Number.isFinite(x))))) return false;
  return true;
}

function publicHeartbeat(hb: AgentHeartbeat): AgentHeartbeat {
  // Legacy errors/metrics may contain personal context. Never copy free-form strings.
  const metrics: Record<string, number> = {};
  for (const key of ['score', 'confidence', 'last_score', 'duration_ms', 'dispatch', 'candles']) {
    const value = hb.metrics?.[key];
    if (typeof value === 'number' && Number.isFinite(value)) metrics[key] = value;
  }
  return { name: hb.name, status: hb.status, last_beat_ms: hb.last_beat_ms,
    last_error: hb.last_error ? 'AGENT_REPORTED_ERROR' : null,
    ...(Object.keys(metrics).length && !['memory', 'execution', 'risk'].includes(hb.name) ? { metrics } : {}) };
}

/** Strict public observation projection. Scope is provenance, never authorization.
 * Trusted dispatchers must construct it; raw model/memory results are not bus input.
 * No TTL is invented for signals. Only an explicit source validity date can prove freshness.
 */
function publicSignal(value: unknown): AgentSignal | null {
  if (!isRecord(value) || !keysOnly(value, ['agent', 'type', 'symbol', 'direction', 'confidence', 'reasoning', 'data', 'ts']) ||
      !isAgent(value.agent) || !['market_data', 'technical', 'sentiment', 'onchain', 'macro', 'defi'].includes(value.agent) ||
      typeof value.type !== 'string' || ![`${value.agent}_signal`, ...(value.agent === 'macro' ? ['macro_snapshot'] : value.agent === 'defi' ? ['defi_flow'] : [])].includes(value.type) ||
      (typeof value.direction !== 'string' || !['bullish', 'bearish', 'neutral'].includes(value.direction)) || typeof value.confidence !== 'number' ||
      !Number.isFinite(value.confidence) || value.confidence < 0 || value.confidence > 1 ||
      typeof value.reasoning !== 'string' || value.reasoning.length > 2000 || !isTimestamp(value.ts) ||
      (value.symbol !== undefined && (typeof value.symbol !== 'string' || !/^[A-Z0-9]{1,20}(?:\/[A-Z0-9]{1,20})?$/.test(value.symbol)))) return null;
  const d = value.data;
  if (!isRecord(d) || !keysOnly(d, ['scope', 'available', 'sources', 'confidence_kind', 'freshness', 'current']) ||
      d.scope !== 'global' || d.available !== true || !Array.isArray(d.sources) || !d.sources.length || d.sources.length > 32 ||
      (d.confidence_kind !== undefined && d.confidence_kind !== 'heuristic_uncalibrated')) return null;
  const sources: Array<{ source: string; observed_at: string; valid_until: string | null }> = [];
  for (const source of d.sources) {
    if (!isRecord(source) || !keysOnly(source, ['source', 'observed_at', 'valid_until']) || typeof source.source !== 'string') return null;
    try {
      const url = new URL(source.source);
      if (url.protocol !== 'https:' || url.username || url.password) return null;
    } catch { return null; }
    const observed = isoTime(source.observed_at);
    const until = source.valid_until === undefined || source.valid_until === null ? null : isoTime(source.valid_until);
    if (observed === null || observed > value.ts || (source.valid_until != null && until === null) || (until !== null && until < observed)) return null;
    sources.push({ source: source.source, observed_at: source.observed_at as string, valid_until: until === null ? null : source.valid_until as string });
  }
  const freshness = sources.some(s => s.valid_until !== null && Date.parse(s.valid_until) <= Date.now()) ? 'stale'
    : sources.some(s => s.valid_until === null) ? 'unknown' : 'fresh';
  // Recompute even if a stored/model payload claims current=true.
  return { agent: value.agent, type: value.type, ...(value.symbol ? { symbol: value.symbol as string } : {}),
    direction: value.direction as AgentSignal['direction'], confidence: value.confidence, reasoning: value.reasoning, ts: value.ts,
    data: { scope: 'global', available: true, sources, confidence_kind: 'heuristic_uncalibrated', freshness, current: freshness === 'fresh' } };
}

export async function publishHeartbeat(hb: AgentHeartbeat): Promise<void> {
  if (!validHeartbeat(hb) || hb.last_beat_ms <= Date.now() - HB_TTL * 1000) throw new Error('AGENT_HEARTBEAT_INVALID');
  try { await redis.set(HB_KEY(hb.name), publicHeartbeat(hb), { ex: HB_TTL }); }
  catch { throw new Error('AGENT_BUS_WRITE_UNCONFIRMED'); }
}

/** Expiration/missing differs from corrupt data and from Redis failure. */
export async function readAllHeartbeats(): Promise<AgentHeartbeat[]> {
  const out: AgentHeartbeat[] = [];
  for (const name of AGENT_NAMES) {
    const stopped: AgentHeartbeat = { name, status: 'stopped', last_beat_ms: 0, last_error: null };
    try {
      const hb = await redis.get<unknown>(HB_KEY(name));
      if (hb === null || hb === undefined) out.push(stopped);
      else if (!validHeartbeat(hb) || hb.name !== name) out.push({ ...stopped, status: 'error', last_error: 'AGENT_HEARTBEAT_INVALID' });
      else out.push(hb.last_beat_ms <= Date.now() - HB_TTL * 1000 ? stopped : publicHeartbeat(hb));
    } catch { out.push({ ...stopped, status: 'error', last_error: 'AGENT_BUS_READ_UNAVAILABLE' }); }
  }
  return out;
}

/** A write error is unconfirmed (LPUSH may already have succeeded). Do not retry blindly. */
export async function publishSignal(sig: AgentSignal): Promise<void> {
  const value = publicSignal(sig);
  if (!value) throw new Error('AGENT_SIGNAL_INVALID');
  try {
    await redis.lpush(SIGNAL_LIST, JSON.stringify(value));
    await redis.ltrim(SIGNAL_LIST, 0, SIGNAL_MAX - 1);
  } catch { throw new Error('AGENT_BUS_WRITE_UNCONFIRMED'); }
}

/** Public historical observations only. Consumers must respect data.current/freshness. */
export async function readRecentSignals(limit = 50): Promise<AgentSignal[]> {
  if (!Number.isInteger(limit) || limit < 0 || limit > SIGNAL_MAX) throw new Error('AGENT_SIGNAL_LIMIT_INVALID');
  if (limit === 0) return [];
  let raw: unknown;
  try { raw = await redis.lrange(SIGNAL_LIST, 0, limit - 1); }
  catch { throw new Error('AGENT_BUS_READ_UNAVAILABLE'); }
  if (!Array.isArray(raw)) throw new Error('AGENT_BUS_READ_UNAVAILABLE');
  return raw.flatMap(entry => {
    try {
      const sig = publicSignal(typeof entry === 'string' ? JSON.parse(entry) : entry);
      return sig ? [sig] : [];
    } catch { return []; }
  });
}
