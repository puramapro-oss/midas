import { z } from 'zod';
import { recordedTradeDto, type RecordedTrade } from '@/lib/trading/recorded-performance';
import type { PaperTrade } from './paper-view';

const receiptSchema = z.object({
  is_paper: z.literal(true),
  price_basis: z.literal('public_observation_simulation'),
  replayed: z.boolean(),
  trade: z.record(z.string(), z.unknown()),
  actions: z.array(z.object({
    position_id: z.string(),
    action: z.enum(['close_manual', 'close_sl', 'close_tp', 'close_trailing', 'move_breakeven', 'update_trailing']),
    reason: z.string(),
    new_stop_loss: z.number().finite().positive().nullable(),
    close_price: z.number().finite().positive().nullable(),
  })),
});

/** Validate the existing API/SQL receipt, never infer a close from HTTP 200.
 * The account comes from Auth and the immutable entry amounts from the last
 * checked history, not from claims inside the mutation response.
 * Reuse the recorded-history money/date/P&L contract; no client fee engine.
 */
export function verifiedPaperClose(value: unknown, ownerId: string, expected: PaperTrade): boolean {
  const result = receiptSchema.safeParse(value);
  if (!result.success || !ownerId || expected.status !== 'open') return false;
  const { trade, actions, replayed } = result.data;
  if (trade.user_id !== ownerId || trade.id !== expected.id || trade.is_paper_trade !== true || trade.status !== 'closed') return false;
  try {
    // recordedTradeDto performs runtime validation of every financial/date field.
    const recorded = recordedTradeDto(trade as unknown as RecordedTrade);
    if (recorded.pair !== expected.pair || recorded.side !== expected.side ||
      recorded.quantity !== expected.quantity || recorded.quote_amount !== expected.quote_amount ||
      recorded.entry_price !== expected.entry_price || recorded.fees < expected.fees ||
      Date.parse(recorded.created_at) !== Date.parse(expected.created_at)) return false;
    if (actions.some(action => action.position_id !== expected.id)) return false;
    if (replayed) return actions.length === 0;
    return actions.some(action => action.action.startsWith('close_') && action.close_price === recorded.exit_price);
  } catch {
    return false;
  }
}
