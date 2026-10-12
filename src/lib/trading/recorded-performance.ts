import type { SupabaseClient } from '@supabase/supabase-js';
import { netRecordedPnl } from './recorded-pnl.ts';

export type HistoryCode = 'HISTORY_UNAVAILABLE' | 'HISTORY_INCOMPLETE' | 'HISTORY_LIMIT' | 'INVALID_HISTORY' | 'HISTORY_BASIS_UNKNOWN' | 'INVALID_QUERY';
export class RecordedHistoryError extends Error {
  readonly code: HistoryCode;
  constructor(code: HistoryCode) { super(code); this.code = code; }
}
export const MAX_RECORDED_POSITIONS = 10000;
export const RECORDED_CACHE = { 'Cache-Control': 'private, no-store' };
export function recordedError(error: unknown) {
  const code = error instanceof RecordedHistoryError ? error.code : 'HISTORY_UNAVAILABLE';
  return { body: { code, error: code === 'INVALID_QUERY' ? 'Paramètres invalides.' : 'Historique indisponible ou non vérifiable. Aucun total calculé.' }, status: code === 'INVALID_QUERY' ? 400 : 503 };
}
export interface RecordedTrade {
  id: string; user_id: string; is_paper_trade: boolean; pair: string; side: string;
  strategy: string; status: string; quantity: number; quote_amount: number; entry_price: number;
  exit_price: number | null; stop_loss: number | null; take_profit: number | null;
  pnl: number | null; pnl_basis: 'gross' | 'net' | null; fees: number; exchange: string;
  created_at: string; updated_at: string; closed_at: string | null;
}

/** Explicit timezone required; reject calendar rollover and local-time ambiguity. */
export function recordedTimestamp(value: unknown): number {
  if (typeof value !== 'string') return NaN;
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,9})?(Z|[+-]\d{2}:\d{2})$/.exec(value);
  if (!m) return NaN;
  const [year, month, day, hour, minute, second] = m.slice(1, 7).map(Number);
  const date = new Date(`${m[1]}-${m[2]}-${m[3]}T00:00:00Z`);
  if (date.getUTCFullYear() !== year || date.getUTCMonth() + 1 !== month || date.getUTCDate() !== day || hour > 23 || minute > 59 || second > 59) return NaN;
  if (m[7] !== 'Z' && (Number(m[7].slice(1, 3)) > 23 || Number(m[7].slice(4)) > 59)) return NaN;
  return Date.parse(value);
}
function amount(value: unknown): number {
  return typeof value === 'number' || (typeof value === 'string' && value.trim() !== '') ? Number(value) : NaN;
}
function checkedSum(values: number[]): number {
  const result = values.reduce((sum, value) => sum + value, 0);
  if (!Number.isFinite(result)) throw new RecordedHistoryError('INVALID_HISTORY');
  return result;
}
function validateTrade(raw: RecordedTrade, asOf: number): RecordedTrade {
  const row = { ...raw };
  const created = recordedTimestamp(row.created_at), updated = recordedTimestamp(row.updated_at);
  if (typeof row.id !== 'string' || !row.id || typeof row.strategy !== 'string' || typeof row.exchange !== 'string' || !['open', 'closed', 'cancelled', 'error'].includes(row.status) ||
      !['buy', 'sell'].includes(row.side) || !/^[A-Z0-9]{2,15}\/USDT$/.test(row.pair) ||
      !Number.isFinite(created) || !Number.isFinite(updated) || created > updated || updated > asOf)
    throw new RecordedHistoryError('INVALID_HISTORY');
  for (const key of ['quantity', 'quote_amount', 'entry_price', 'fees'] as const) {
    row[key] = amount(row[key]);
    if (!Number.isFinite(row[key]) || (key === 'fees' ? row[key] < 0 : row[key] <= 0)) throw new RecordedHistoryError('INVALID_HISTORY');
  }
  // NUMERIC rounding: base quantity is distinct from the quote notional.
  const notional = row.quantity * row.entry_price;
  if (!Number.isFinite(notional) || Math.abs(notional - row.quote_amount) > row.entry_price * 1e-8 + Math.max(1, row.quote_amount) * 1e-8)
    throw new RecordedHistoryError('INVALID_HISTORY');
  for (const key of ['exit_price', 'stop_loss', 'take_profit'] as const) {
    if (row[key] !== null) {
      row[key] = amount(row[key]);
      if (!Number.isFinite(row[key]) || row[key]! <= 0) throw new RecordedHistoryError('INVALID_HISTORY');
    }
  }
  if (row.pnl !== null) {
    row.pnl = amount(row.pnl);
    if (!Number.isFinite(row.pnl)) throw new RecordedHistoryError('INVALID_HISTORY');
  }
  if (row.closed_at !== null) {
    const closed = recordedTimestamp(row.closed_at);
    if (!Number.isFinite(closed) || closed < created || closed > updated) throw new RecordedHistoryError('INVALID_HISTORY');
    row.closed_at = new Date(closed).toISOString();
  }
  if (row.status === 'closed' && (row.closed_at === null || row.exit_price === null || row.pnl === null)) throw new RecordedHistoryError('INVALID_HISTORY');
  if (row.status !== 'closed' && (row.closed_at !== null || (row.pnl !== null && row.pnl !== 0))) throw new RecordedHistoryError('INVALID_HISTORY');
  row.created_at = new Date(created).toISOString(); row.updated_at = new Date(updated).toISOString();
  return row;
}

/** Bounded completeness checks, NOT an atomic snapshot. Count changes, duplicates,
 * missing pages and updates after asOf abort. Same-count changes before the cutoff
 * cannot be excluded without a transactional DB snapshot. */
export async function readPaperTrades(db: SupabaseClient, userId: string, asOf = Date.now()) {
  if (!userId || !Number.isFinite(new Date(asOf).getTime())) throw new RecordedHistoryError('INVALID_HISTORY');
  const trades: RecordedTrade[] = [], ids = new Set<string>();
  const deadline = AbortSignal.timeout(15000);
  let expected: number | null = null;
  do {
    let page;
    try {
      page = await db.from('trades')
        .select('id, user_id, is_paper_trade, pair, side, strategy, status, quantity, quote_amount, entry_price, exit_price, stop_loss, take_profit, pnl, pnl_basis, fees, exchange, created_at, updated_at, closed_at', { count: 'exact' })
        .eq('user_id', userId).eq('is_paper_trade', true).lte('created_at', new Date(asOf).toISOString())
        .order('id', { ascending: true }).range(trades.length, trades.length + 249).abortSignal(deadline);
    } catch { throw new RecordedHistoryError('HISTORY_UNAVAILABLE'); }
    const { data, error, count } = page;
    if (error || !Array.isArray(data)) throw new RecordedHistoryError('HISTORY_UNAVAILABLE');
    if (count === null || !Number.isSafeInteger(count) || count < 0) throw new RecordedHistoryError('HISTORY_INCOMPLETE');
    if (count > MAX_RECORDED_POSITIONS) throw new RecordedHistoryError('HISTORY_LIMIT');
    if ((expected !== null && expected !== count) || (!data.length && trades.length < count)) throw new RecordedHistoryError('HISTORY_INCOMPLETE');
    expected = count;
    for (const raw of data) {
      if (raw.user_id !== userId || raw.is_paper_trade !== true || ids.has(raw.id)) throw new RecordedHistoryError('HISTORY_INCOMPLETE');
      const row = validateTrade(raw as RecordedTrade, asOf);
      ids.add(row.id); trades.push(row);
    }
    if (trades.length > count) throw new RecordedHistoryError('HISTORY_INCOMPLETE');
  } while (trades.length < expected);
  return trades;
}

export function recordedTradeDto(raw: RecordedTrade, asOf = Date.now()) {
  const row = validateTrade(raw, asOf);
  let grossPnl: number | null = null, netPnl: number | null = null;
  if (row.status === 'closed') {
    if (row.pnl_basis !== 'gross' && row.pnl_basis !== 'net') throw new RecordedHistoryError('HISTORY_BASIS_UNKNOWN');
    netPnl = row.pnl_basis === 'gross' ? netRecordedPnl(row.pnl, row.fees) : row.pnl;
    if (netPnl === null) throw new RecordedHistoryError('INVALID_HISTORY');
    grossPnl = checkedSum([netPnl, row.fees]);
  }
  return { ...row, recordedPnl: row.pnl, pnlBasis: row.pnl_basis, grossPnl, netPnl };
}

export function summarizeRecordedTrades(trades: RecordedTrade[], asOf = Date.now()) {
  if (!Number.isFinite(new Date(asOf).getTime())) throw new RecordedHistoryError('INVALID_HISTORY');
  const rows = trades.map(t => recordedTradeDto(t, asOf));
  const closed = rows.filter(t => t.status === 'closed').map(t => ({ ...t, netPnl: t.netPnl!, closedTime: recordedTimestamp(t.closed_at) }))
    .sort((a, b) => a.closedTime - b.closedTime || a.id.localeCompare(b.id));
  const gains = closed.filter(t => t.netPnl > 0), losses = closed.filter(t => t.netPnl < 0);
  const sum = (items: typeof closed) => checkedSum(items.map(t => t.netPnl));
  const totalWins = sum(gains), totalLosses = -sum(losses);
  let cumulative = 0, peak = 0, maxDrawdown = 0;
  const realizedByTime = new Map<number, number>();
  for (const t of closed) realizedByTime.set(t.closedTime, checkedSum([realizedByTime.get(t.closedTime) ?? 0, t.netPnl]));
  for (const pnl of realizedByTime.values()) {
    cumulative = checkedSum([cumulative, pnl]); peak = Math.max(peak, cumulative);
    maxDrawdown = Math.max(maxDrawdown, checkedSum([peak, -cumulative]));
  }
  const totalPnl = sum(closed), totalFees = checkedSum(closed.map(t => t.fees));
  const profitFactor = totalLosses > 0 ? totalWins / totalLosses : null;
  return {
    totalPnl, totalFees, grossPnl: checkedSum([totalPnl, totalFees]), totalTrades: closed.length,
    winningTrades: gains.length, losingTrades: losses.length, breakevenTrades: closed.length - gains.length - losses.length,
    winRate: closed.length ? gains.length / closed.length * 100 : null,
    avgWin: gains.length ? totalWins / gains.length : null, avgLoss: losses.length ? totalLosses / losses.length : null,
    bestTrade: closed.length ? Math.max(...closed.map(t => t.netPnl)) : null,
    worstTrade: closed.length ? Math.min(...closed.map(t => t.netPnl)) : null,
    profitFactor: profitFactor !== null && Number.isFinite(profitFactor) ? profitFactor : null,
    maxDrawdown, periodPnl: {
      day: sum(closed.filter(t => t.closedTime >= asOf - 86400000)),
      week: sum(closed.filter(t => t.closedTime >= asOf - 7 * 86400000)),
      month: sum(closed.filter(t => t.closedTime >= asOf - 30 * 86400000)),
    }, recentTrades: closed.slice(-50).reverse(),
  };
}

/** Quoting alone does not stop spreadsheet formula execution in text cells. */
export function escapeTradeCsv(value: unknown): string {
  if (value === null || value === undefined) return '';
  let str = String(value);
  if (typeof value === 'string' && /^[\s\u0000-\u001f]*[=+@-]/.test(str)) str = `'${str}`;
  return `"${str.replace(/"/g, '""')}"`;
}
