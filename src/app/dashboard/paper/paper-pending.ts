import { z } from 'zod';
import { paperTradeSchema, type PaperTrade } from './paper-view';

const openSchema = z.object({
  operation_id: z.uuid(), pair: z.string().regex(/^[A-Z0-9]+\/USDT$/), side: z.enum(['buy', 'sell']),
  quoteAmount: z.number().finite().positive().max(1_000_000),
  stopLossPct: z.number().finite().min(0.1).max(15), takeProfitPct: z.number().finite().positive().max(100),
}).strict().refine(value => value.takeProfitPct / value.stopLossPct >= 1.5);
const stateSchema = z.object({ version: z.literal(1), ownerId: z.string().min(1),
  open: openSchema.nullable(), closes: z.array(paperTradeSchema.refine(trade => trade.status === 'open')).max(100),
}).strict();
export type PendingOpen = z.infer<typeof openSchema>;
type PendingState = z.infer<typeof stateSchema>;
type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>;
const key = (ownerId: string) => `midas-paper-pending-v1:${encodeURIComponent(ownerId)}`;

/** Tab-local recovery hints, never credentials or proof of execution. No TTL may
 * silently discard an unknown commit. Only the matching owner's UI can use it;
 * the authenticated server rechecks identity, parameters and the durable receipt.
 * Unavailable/corrupt storage fails closed BEFORE any new mutation. */
export function readPendingPaper(ownerId: string, storage: Storage = sessionStorage): PendingState {
  const raw = storage.getItem(key(ownerId));
  if (raw === null) return { version: 1, ownerId, open: null, closes: [] };
  if (raw.length > 200_000) throw new Error('Pending recovery too large');
  const value = stateSchema.parse(JSON.parse(raw));
  if (value.ownerId !== ownerId || new Set(value.closes.map(trade => trade.id)).size !== value.closes.length) throw new Error('Pending recovery owner/identity mismatch');
  return value;
}

export function rememberPaperOpen(ownerId: string, open: PendingOpen | null, storage: Storage = sessionStorage): void {
  const state = readPendingPaper(ownerId, storage);
  if (state.open && open && JSON.stringify(state.open) !== JSON.stringify(openSchema.parse(open))) throw new Error('Unresolved opening cannot be replaced');
  storage.setItem(key(ownerId), JSON.stringify(stateSchema.parse({ ...state, open })));
}

export function rememberPaperClose(ownerId: string, trade: PaperTrade, storage: Storage = sessionStorage): void {
  const state = readPendingPaper(ownerId, storage);
  const previous = state.closes.find(value => value.id === trade.id);
  if (previous && JSON.stringify(previous) !== JSON.stringify(paperTradeSchema.parse(trade))) throw new Error('Unresolved closing cannot be replaced');
  storage.setItem(key(ownerId), JSON.stringify(stateSchema.parse({ ...state, closes: previous ? state.closes : [...state.closes, trade] })));
}

export function forgetPaperClose(ownerId: string, id: string, storage: Storage = sessionStorage): void {
  const state = readPendingPaper(ownerId, storage);
  storage.setItem(key(ownerId), JSON.stringify({ ...state, closes: state.closes.filter(trade => trade.id !== id) }));
}
