// Existing retrospective trade memory; never a predictive prior or global signal.
import type { AgentResult } from './types';
import { createServiceClient } from '@/lib/supabase/server';
import { readMemoryHistory, type MemoryScope } from './memory-history';
import { summarizeRecordedTrades } from '@/lib/trading/recorded-performance';

export async function analyzeMemory(pair: string, scope?: MemoryScope): Promise<AgentResult> {
  const started = performance.now();
  let data: Record<string, unknown> = { availability: 'unavailable', code: 'MEMORY_SCOPE_REQUIRED', trades_analyzed: null };
  let reasoning = 'Mémoire indisponible : compte et mode explicites requis.';
  if (scope && typeof scope.userId === 'string' && scope.userId.trim() && typeof scope.isPaper === 'boolean') {
    try {
      const history = await readMemoryHistory(createServiceClient(), pair, scope);
      const summary = summarizeRecordedTrades(history.trades, Date.parse(history.asOf));
      data = { availability: 'available', code: 'RECORDED_HISTORY', summary,
        trades_analyzed: history.trades.length, as_of: history.asOf, since: history.since,
        atomic_snapshot: history.atomicSnapshot, kind: 'observation', mode: scope.isPaper ? 'paper' : 'live' };
      reasoning = `${history.trades.length} clôtures observées sur 90 jours; P&L enregistré calculé par le contrat canonique. Observation rétrospective, aucun signal prédictif.`;
    } catch (error) {
      const allowed = ['MEMORY_SCOPE_REQUIRED', 'MEMORY_HISTORY_UNAVAILABLE', 'MEMORY_HISTORY_INCOMPLETE', 'MEMORY_HISTORY_INVALID', 'HISTORY_BASIS_UNKNOWN', 'INVALID_HISTORY'];
      const code = error instanceof Error && allowed.includes(error.message) ? error.message : 'MEMORY_HISTORY_UNAVAILABLE';
      data = { availability: 'unavailable', code, trades_analyzed: null };
      reasoning = `Mémoire indisponible (${code}); aucun historique ou rendement fabriqué.`;
    }
  }
  return { agent_name: 'memory', signal: 'neutral', score: 0, confidence: 0, reasoning,
    data: { ...data, duration_ms: performance.now() - started }, timestamp: new Date() };
}
