import { z } from 'zod';

// Presentation contract agreed with T4. No financial aggregation in the client.
const finite = z.number().finite();
const count = finite.int().nonnegative();
const date = z.iso.datetime({ offset: true });
export const paperTradeSchema = z.object({
  id: z.string().min(1),
  pair: z.string().regex(/^[A-Z0-9]+\/USDT$/),
  side: z.enum(['buy', 'sell']),
  quantity: finite.positive(),
  quote_amount: finite.positive(),
  entry_price: finite.positive(),
  exit_price: finite.positive().nullable(),
  fees: finite.nonnegative(),
  netPnl: finite.nullable(),
  pnlBasis: z.enum(['gross', 'net']).nullable(),
  status: z.enum(['open', 'closed', 'cancelled', 'error']),
  strategy: z.string().nullable(),
  created_at: date,
  closed_at: date.nullable(),
}).refine((trade) => trade.status !== 'closed' || (
  trade.netPnl !== null && trade.pnlBasis !== null && trade.closed_at !== null && trade.exit_price !== null
), 'Clôture non vérifiable');

const snapshotSchema = z.object({
  trades: z.array(paperTradeSchema),
  stats: z.object({
    total: count, open: count, closed: count, cancelled: count, error: count,
    wins: count, losses: count, breakeven: count,
    winRate: finite.min(0).max(100).nullable(),
    totalPnl: finite, grossPnl: finite, totalFees: finite.nonnegative(), openFees: finite.nonnegative(),
  }),
  pagination: z.object({ offset: count, limit: count.min(1).max(100), returned: count, total: count, hasMore: z.boolean() }),
  scope: z.object({
    mode: z.literal('paper'), currency: z.literal('USDT'), asOf: date,
    pnlBasis: z.literal('realized_net_of_recorded_fees'),
    completenessChecked: z.literal(true), atomicSnapshot: z.literal(false), maximumPositions: z.literal(10000),
  }),
}).refine(({ trades, stats, pagination }) => (
  pagination.returned === trades.length && pagination.total === stats.total &&
  trades.length === Math.min(pagination.limit, Math.max(0, pagination.total - pagination.offset)) &&
  stats.total <= 10000 && new Set(trades.map((trade) => trade.id)).size === trades.length &&
  pagination.hasMore === (pagination.offset + trades.length < pagination.total) &&
  stats.open + stats.closed + stats.cancelled + stats.error === stats.total &&
  stats.wins + stats.losses + stats.breakeven === stats.closed &&
  (stats.closed === 0 ? stats.winRate === null : stats.winRate !== null)
), 'Couverture non vérifiable');

export type PaperTrade = z.infer<typeof paperTradeSchema>;
export type PaperSnapshot = z.infer<typeof snapshotSchema>;

export function parsePaperSnapshot(value: unknown, offset: number, limit: number): PaperSnapshot {
  const parsed = snapshotSchema.safeParse(value);
  if (!parsed.success || parsed.data.pagination.offset !== offset || parsed.data.pagination.limit !== limit) {
    throw new Error('Historique indisponible : données ou couverture non vérifiables. Aucun total ne peut être affiché.');
  }
  return parsed.data;
}

export function formatPaperNumber(value: number, signed = false): string {
  if (!Number.isFinite(value)) return 'Indisponible';
  if (value !== 0 && Math.abs(value) < 0.00000001) return value < 0 ? '−<0,00000001' : '<0,00000001';
  return new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 8,
    signDisplay: signed ? 'exceptZero' : 'auto' }).format(Object.is(value, -0) ? 0 : value);
}

export function formatPaperDate(value: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return 'Date indisponible';
  return new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }).format(date) + ' UTC';
}

export function paperReadError(status: number): string {
  if (status === 401) return 'Session expirée. Reconnecte-toi pour consulter ton historique.';
  if (status === 403) return 'Accès refusé à cet historique.';
  if (status === 429) return 'Trop de requêtes. Patiente avant de réessayer.';
  return 'Historique indisponible. Réessaie avec Actualiser. Aucun total ne peut être affiché.';
}
