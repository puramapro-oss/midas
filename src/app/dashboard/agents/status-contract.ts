import { z } from 'zod';

const source = z.object({
  source: z.url().refine(value => { const u = new URL(value); return u.protocol === 'https:' && !u.username && !u.password; }),
  observed_at: z.iso.datetime(), valid_until: z.iso.datetime().nullable(),
});
export const agentStatusSchema = z.object({
  agents: z.array(z.object({ name: z.string(), status: z.enum(['running', 'stopped', 'error', 'safe_mode']),
    last_beat_ms: z.number().nonnegative(), seconds_since_last_beat: z.number().nonnegative().nullable(),
    last_error: z.string().nullable().optional() })),
  signals: z.array(z.object({ agent: z.string(), type: z.string(), symbol: z.string().optional(),
    direction: z.enum(['bullish', 'bearish', 'neutral']), confidence: z.number().min(0).max(1),
    reasoning: z.string(), ts: z.number().positive(),
    data: z.object({ sources: z.array(source).min(1) }).optional() })),
  ts: z.number().positive(),
});
export type AgentStatus = z.infer<typeof agentStatusSchema>;
export function signalFreshness(signal: AgentStatus['signals'][number], now: number): string {
  const sources = signal.data?.sources;
  if (!sources?.length || sources.some(s => Date.parse(s.observed_at) > now)) return 'Fraîcheur inconnue';
  if (sources.some(s => s.valid_until !== null && Date.parse(s.valid_until) <= now)) return 'Données périmées';
  if (sources.some(s => s.valid_until === null)) return 'Fraîcheur inconnue';
  return 'Validité déclarée par les sources';
}
