import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { z } from 'zod';
import { analyzeMacro } from '@/lib/agents/macro-agent';
import { analyzeDefi } from '@/lib/agents/defi-agent';
import { analyzeMemory } from '@/lib/agents/memory-agent';
import { analyzeSentiment } from '@/lib/agents/sentiment-agent';
import { analyzeOnChain } from '@/lib/agents/onchain-agent';
import { analyzeCalendar } from '@/lib/agents/calendar-agent';
import { analyzeTechnical } from '@/lib/agents/technical-agent';
import { analyzePatterns } from '@/lib/agents/pattern-agent';
import { analyzeRisk } from '@/lib/agents/risk-agent';
import { analyzeExecution } from '@/lib/agents/execution-agent';
import { AGENT_NAMES, publishHeartbeat, publishSignal, type AgentName as BusAgentName } from '@/lib/agents/agent-bus';
import { publicObservation } from '@/lib/agents/public-observation';
import { agentRequestLifetime, AgentRequestInterrupted } from '@/lib/agents/request-lifetime';
import { admitObservations, calculateCompositeScore } from '@/lib/ai/scoring';
import { fetchKlinesWithSource } from '@/lib/exchange/binance-public';
import type { AgentResult, Candle, MarketRegime } from '@/lib/agents/types';

const ALL_AGENTS = [
  'macro',
  'defi',
  'memory',
  'sentiment',
  'onchain',
  'calendar',
  'technical',
  'pattern',
  'risk',
  'execution',
] as const;

type AgentName = (typeof ALL_AGENTS)[number];

const bodySchema = z.object({
  pair: z.string().min(2).max(20).default('BTC/USDT'),
  agents: z.array(z.enum(ALL_AGENTS)).max(ALL_AGENTS.length).optional(),
  interval: z.enum(['1m', '5m', '15m', '1h', '4h', '1d']).default('1h'),
});

/**
 * Lance les agents Phase 2 (8 agents directionnels) sur une paire.
 * Publie heartbeats + signaux dans Redis. Retourne les résultats agrégés.
 */
// The global D2=A authorization belongs to the middleware (T2).
async function getAuthUser() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  return user;
}

export async function POST(req: NextRequest) {
  const lifetime = agentRequestLifetime(req.signal);
  let publication: 'not_started' | 'unknown' | 'confirmed' = 'not_started';
  try {
    if (req.signal.aborted) return NextResponse.json({ error: 'AGENTS_CANCELLED' }, { status: 499 });
    const user = await lifetime.run(getAuthUser);
    if (!user) {
      return NextResponse.json({ error: 'Non autorisé' }, { status: 401 });
    }

    const json = await lifetime.run(() => req.json());
    const { pair, agents, interval } = bodySchema.parse(json);
    const requested: AgentName[] = [...new Set(agents ?? ALL_AGENTS)];
    if (req.signal.aborted) return NextResponse.json({ error: 'AGENTS_CANCELLED' }, { status: 499 });

    // Master heartbeat
    publication = 'unknown';
    await lifetime.run(() => publishHeartbeat({
      name: 'master',
      status: 'running',
      last_beat_ms: Date.now(),
      metrics: { dispatch: requested.length },
    }));

    // Fetch candles si n'importe quel agent qui en a besoin est demandé
    const needsCandles =
      requested.includes('technical') ||
      requested.includes('pattern') ||
      requested.includes('risk') ||
      requested.includes('execution');

    let candles: Candle[] = [];
    let candleSource = 'none';
    if (needsCandles) {
      try {
        const result = await lifetime.run(() => fetchKlinesWithSource(pair, interval, 200));
        candles = result.candles;
        candleSource = result.source;
        await lifetime.run(() => publishHeartbeat({
          name: 'market_data',
          status: candles.length > 0 ? 'running' : 'error',
          last_beat_ms: Date.now(),
          last_error: candles.length === 0 ? 'no candles from any source' : null,
          metrics: { candles: candles.length, interval, source: candleSource },
        }));
      } catch (error) {
        if (error instanceof AgentRequestInterrupted || (error instanceof Error && error.message === 'AGENT_BUS_WRITE_UNCONFIRMED')) throw error;
        await lifetime.run(() => publishHeartbeat({
          name: 'market_data',
          status: 'error',
          last_beat_ms: Date.now(),
          last_error: 'CANDLES_UNAVAILABLE',
        }));
      }
    }
    if (req.signal.aborted) return NextResponse.json({ error: 'AGENTS_CANCELLED' }, { status: 499 });

    const tasks: Promise<AgentResult>[] = [];
    const labels: AgentName[] = [];

    for (const a of requested) {
      const previousTaskCount = tasks.length;
      switch (a) {
        case 'macro':
          tasks.push(analyzeMacro(pair));
          break;
        case 'defi':
          tasks.push(analyzeDefi(pair));
          break;
        case 'memory':
          tasks.push(analyzeMemory(pair, { userId: user.id, isPaper: true }));
          break;
        case 'sentiment':
          tasks.push(analyzeSentiment(pair));
          break;
        case 'onchain':
          tasks.push(analyzeOnChain(pair));
          break;
        case 'calendar':
          tasks.push(analyzeCalendar(pair));
          break;
        case 'technical':
          if (candles.length > 0) tasks.push(analyzeTechnical(pair, candles));
          break;
        case 'pattern':
          if (candles.length > 0) tasks.push(analyzePatterns(pair, candles));
          break;
        case 'risk': {
          if (candles.length > 0) {
            const lastClose = candles[candles.length - 1].close;
            tasks.push(
              analyzeRisk({
                pair,
                action: 'buy',
                entry_price: lastClose,
                stop_loss: lastClose * 0.97,
                take_profit: lastClose * 1.06,
                position_size_pct: 2,
                account_balance: 10_000,
                current_drawdown_pct: 0,
                open_positions: 0,
                daily_trades_count: 0,
                regime: 'ranging' as MarketRegime,
                candles,
                composite_score: 0.3,
                confidence: 0.7,
              }),
            );
          }
          break;
        }
        case 'execution': {
          if (candles.length > 0) {
            const lastClose = candles[candles.length - 1].close;
            tasks.push(
              analyzeExecution({
                pair,
                action: 'buy',
                entry_price: lastClose,
                stop_loss: lastClose * 0.97,
                take_profit: lastClose * 1.06,
                position_size_usd: 200,
                candles,
              }),
            );
          }
          break;
        }
      }
      if (tasks.length > previousTaskCount) labels.push(a);
    }

    const settled = await lifetime.run(() => Promise.allSettled(tasks));
    // Existing agents have no upstream cancellation contract. Discard this
    // response; never claim cancellation of their own provider/bus work.
    if (req.signal.aborted) return NextResponse.json({ error: 'AGENTS_CANCELLED' }, { status: 499 });
    const results = settled.map((s, i) =>
      s.status === 'fulfilled'
        ? s.value
        : {
            agent_name: labels[i] ?? 'unknown',
            signal: 'neutral' as const,
            score: 0,
            confidence: 0,
            reasoning: 'Agent indisponible',
            data: { availability: 'unavailable' },
            timestamp: new Date(),
          },
    );

    // Global observations only; errors get a heartbeat, never a fabricated signal.
    await lifetime.run(() => Promise.all(
      results.map(async (r, i) => {
        // Personal historical observations never enter the global bus.
        if (['memory', 'risk', 'execution'].includes(labels[i]) || !(AGENT_NAMES as readonly string[]).includes(labels[i])) return;
        const observation = settled[i].status === 'fulfilled' ? publicObservation(r, pair) : null;
        const status = observation ? 'running' : 'error';
        const name = labels[i] as BusAgentName;
        await lifetime.run(() => publishHeartbeat({
          name,
          status,
          last_beat_ms: Date.now(),
          last_error: observation ? null : 'OBSERVATION_UNAVAILABLE_OR_UNKNOWN',
          metrics: { score: r.score, confidence: r.confidence },
        }));
        if (observation) await lifetime.run(() => publishSignal(observation));
      }),
    ));
    publication = 'confirmed';

    const consensus = computeConsensus(results);

    return NextResponse.json({
      pair,
      interval,
      agents_run: labels,
      agents_skipped: requested.filter(name => !labels.includes(name)),
      candles_count: candles.length,
      candles_source: candleSource,
      results,
      consensus,
      publication,
      ts: Date.now(),
    });
  } catch (error) {
    if (error instanceof AgentRequestInterrupted) {
      return NextResponse.json({ error: error.code, publication, upstream_cancellation: false }, { status: error.code === 'AGENTS_CANCELLED' ? 499 : 504 });
    }
    const invalid = error instanceof z.ZodError || error instanceof SyntaxError;
    const unconfirmed = error instanceof Error && error.message === 'AGENT_BUS_WRITE_UNCONFIRMED';
    return NextResponse.json({ error: invalid ? 'INVALID_REQUEST' : unconfirmed ? 'AGENT_BUS_WRITE_UNCONFIRMED' : 'AGENTS_UNAVAILABLE', publication }, { status: invalid ? 400 : 503 });
  } finally {
    lifetime.dispose();
  }
}

interface Consensus {
  available: boolean;
  unavailable_reason: string | null;
  confidence_kind: 'heuristic_uncalibrated';
  direction: 'bullish' | 'bearish' | 'neutral';
  bullish_count: number;
  bearish_count: number;
  neutral_count: number;
  avg_confidence: number;
  composite_score: number;
}

function computeConsensus(results: AgentResult[]): Consensus {
  let bullish = 0,
    bearish = 0,
    neutral = 0;
  const admitted = admitObservations(results);
  const composite = calculateCompositeScore(results);
  for (const r of admitted) {
    if (r.signal === 'bullish') bullish++;
    else if (r.signal === 'bearish') bearish++;
    else neutral++;
  }
  return {
    available: composite.available,
    unavailable_reason: composite.unavailable_reason,
    confidence_kind: composite.confidence_kind,
    direction: composite.signal,
    bullish_count: bullish,
    bearish_count: bearish,
    neutral_count: neutral,
    avg_confidence: composite.confidence,
    composite_score: composite.score,
  };
}

export async function GET() {
  return NextResponse.json({
    info: 'POST { pair: "BTC/USDT", agents?: [...], interval?: "1h" }',
    available_agents: ALL_AGENTS,
  });
}
