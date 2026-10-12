// Account/mode confinement from published PR24, hardened for partial results.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { RecordedTrade } from '@/lib/trading/recorded-performance';

export interface MemoryScope { userId: string; isPaper: boolean; strategy?: string }
export type MemoryTrade = RecordedTrade;

export async function readMemoryHistory(db: Pick<SupabaseClient, 'from'>, pair: string, scope: MemoryScope) {
  if (!scope || typeof scope.userId !== 'string' || !scope.userId.trim() ||
      typeof scope.isPaper !== 'boolean' || typeof pair !== 'string' || !pair.trim() ||
      (scope.strategy !== undefined && (typeof scope.strategy !== 'string' || !scope.strategy.trim()))) {
    throw new Error('MEMORY_SCOPE_REQUIRED');
  }
  const asOf = new Date().toISOString();
  const since = new Date(Date.parse(asOf) - 90 * 86400000).toISOString();
  let query = db.from('trades')
    .select('id, user_id, is_paper_trade, pair, side, status, strategy, quantity, quote_amount, entry_price, exit_price, stop_loss, take_profit, pnl, fees, pnl_basis, exchange, created_at, updated_at, closed_at', { count: 'exact' })
    .eq('user_id', scope.userId).eq('is_paper_trade', scope.isPaper)
    .eq('pair', pair).eq('status', 'closed').gte('closed_at', since).lte('closed_at', asOf)
    .order('closed_at', { ascending: false }).order('id', { ascending: false });
  if (scope.strategy !== undefined) query = query.eq('strategy', scope.strategy);
  const { data, error, count } = await query.limit(501);
  if (error || !Array.isArray(data)) throw new Error('MEMORY_HISTORY_UNAVAILABLE');
  if (!Number.isSafeInteger(count) || count !== data.length || data.length > 500) throw new Error('MEMORY_HISTORY_INCOMPLETE');
  const ids = new Set<string>();
  for (const row of data) {
    const closed = Date.parse(row?.closed_at);
    if (!row || typeof row.id !== 'string' || ids.has(row.id) || row.user_id !== scope.userId ||
        row.is_paper_trade !== scope.isPaper || row.pair !== pair || row.status !== 'closed' ||
        !Number.isFinite(closed) || closed < Date.parse(since) || closed > Date.parse(asOf) ||
        (scope.strategy !== undefined && row.strategy !== scope.strategy)) throw new Error('MEMORY_HISTORY_INVALID');
    ids.add(row.id);
    if (row.pnl_basis !== 'gross' && row.pnl_basis !== 'net') throw new Error('HISTORY_BASIS_UNKNOWN');
  }
  return { trades: data as MemoryTrade[], asOf, since, atomicSnapshot: false as const };
}
