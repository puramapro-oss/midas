export const PUBLIC_AGENT_NAMES = [
  'market_data',
  'technical',
  'sentiment',
  'onchain',
  'macro',
  'defi',
] as const

export type PublicAgentName = (typeof PUBLIC_AGENT_NAMES)[number]
export type SignalDirection = 'BUY' | 'SELL' | 'HOLD'
export type SignalFreshness = 'active' | 'expired' | 'unknown'

export interface DisplayAgentObservation {
  agent: PublicAgentName
  direction: SignalDirection
  confidence: number
  reasoning: string | null
}

export interface DisplaySignal {
  id: string
  pair: string
  exchange: string | null
  direction: SignalDirection
  strength: string | null
  compositeScore: number | null
  entryPrice: number | null
  stopLoss: number | null
  takeProfit: number | null
  riskRewardRatio: number | null
  confidence: number
  timeframe: string
  strategy: string | null
  reasoning: string | null
  freshness: SignalFreshness
  agents: DisplayAgentObservation[]
  createdAt: string
  expiresAt: string | null
}

export interface ParsedSignalsPayload {
  signals: DisplaySignal[]
  rejected: number
}

type UnknownRecord = Record<string, unknown>

const isRecord = (value: unknown): value is UnknownRecord =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const finiteNumber = (value: unknown): number | null => {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value !== 'string' || value.trim() === '') return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

const boundedText = (value: unknown, max: number): string | null => {
  if (typeof value !== 'string') return null
  const normalized = value.trim()
  return normalized ? normalized.slice(0, max) : null
}

const isoDate = (value: unknown): string | null => {
  if (typeof value !== 'string') return null
  const timestamp = Date.parse(value)
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : null
}

const direction = (value: unknown): SignalDirection | null => {
  if (value === 'buy' || value === 'bullish' || value === 'BUY') return 'BUY'
  if (value === 'sell' || value === 'bearish' || value === 'SELL') return 'SELL'
  if (value === 'hold' || value === 'neutral' || value === 'HOLD') return 'HOLD'
  return null
}

const percentage = (value: unknown): number | null => {
  const parsed = finiteNumber(value)
  if (parsed === null || parsed < 0) return null
  const normalized = parsed <= 1 ? parsed * 100 : parsed
  return normalized <= 100 ? Math.round(normalized) : null
}

function parseAgents(indicators: unknown): DisplayAgentObservation[] {
  if (!isRecord(indicators) || !Array.isArray(indicators.agents)) return []

  const accepted = new Map<PublicAgentName, DisplayAgentObservation>()
  for (const candidate of indicators.agents) {
    if (!isRecord(candidate)) continue
    const agent = candidate.agent_name
    if (typeof agent !== 'string' || !PUBLIC_AGENT_NAMES.includes(agent as PublicAgentName)) continue
    const parsedDirection = direction(candidate.signal)
    const confidence = percentage(candidate.confidence)
    if (!parsedDirection || confidence === null) continue
    accepted.set(agent as PublicAgentName, {
      agent: agent as PublicAgentName,
      direction: parsedDirection,
      confidence,
      reasoning: boundedText(candidate.reasoning, 2_000),
    })
  }
  return PUBLIC_AGENT_NAMES.flatMap((name) => {
    const observation = accepted.get(name)
    return observation ? [observation] : []
  })
}

function parseSignal(value: unknown, now: number): DisplaySignal | null {
  if (!isRecord(value)) return null
  const id = boundedText(value.id, 128)
  const pair = boundedText(value.pair, 80)
  const parsedDirection = direction(value.direction)
  const confidence = percentage(value.confidence)
  const createdAt = isoDate(value.created_at)
  if (!id || !pair || !parsedDirection || confidence === null || !createdAt) return null

  const expiresAt = isoDate(value.expires_at)
  const active = value.is_active === true
  const createdTimestamp = Date.parse(createdAt)
  const expiresTimestamp = expiresAt ? Date.parse(expiresAt) : null
  const invalidChronology = createdTimestamp > now
    || (expiresTimestamp !== null && expiresTimestamp < createdTimestamp)
  const freshness: SignalFreshness = !expiresAt
    ? 'unknown'
    : !invalidChronology && active && expiresTimestamp !== null && expiresTimestamp > now
      ? 'active'
      : invalidChronology
        ? 'unknown'
        : 'expired'

  return {
    id,
    pair,
    exchange: boundedText(value.exchange, 80),
    direction: parsedDirection,
    strength: boundedText(value.strength, 40),
    compositeScore: finiteNumber(value.composite_score),
    entryPrice: finiteNumber(value.entry_price),
    stopLoss: finiteNumber(value.stop_loss),
    takeProfit: finiteNumber(value.take_profit),
    riskRewardRatio: finiteNumber(value.risk_reward_ratio),
    confidence,
    timeframe: boundedText(value.timeframe, 40) ?? 'Non précisé',
    strategy: boundedText(value.strategy_recommended, 160),
    reasoning: boundedText(value.reasoning, 4_000),
    freshness,
    agents: parseAgents(value.indicators),
    createdAt,
    expiresAt,
  }
}

export function parseSignalsPayload(payload: unknown, now = Date.now()): ParsedSignalsPayload {
  if (!isRecord(payload) || !Array.isArray(payload.signals)) {
    throw new Error('invalid_signals_payload')
  }

  const signals: DisplaySignal[] = []
  let rejected = 0
  for (const value of payload.signals) {
    const parsed = parseSignal(value, now)
    if (parsed) signals.push(parsed)
    else rejected += 1
  }
  return { signals, rejected }
}
