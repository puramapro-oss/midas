import { createServiceClient } from '@/lib/supabase/server';
import { fetchPaperQuote, type PaperQuote } from '@/lib/exchange/binance-public';
import { validateOperationId } from './paper-validation';

export interface PaperMonitorAction {
  position_id: string;
  action: 'close_manual' | 'close_sl' | 'close_tp' | 'close_trailing' | 'move_breakeven' | 'update_trailing';
  reason: string;
  new_stop_loss: number | null;
  close_price: number | null;
}
export interface PaperObservationResult {
  trade: Record<string, unknown>;
  replayed: boolean;
  actions: PaperMonitorAction[];
}
function validTradeAmounts(trade: Record<string, unknown>): boolean {
  const positive = ['entry_price', 'quantity', 'quote_amount'];
  if (positive.some(key => typeof trade[key] !== 'number' || !Number.isFinite(trade[key]) || (trade[key] as number) <= 0) ||
      typeof trade.fees !== 'number' || !Number.isFinite(trade.fees) || trade.fees < 0) return false;
  if (trade.status === 'closed') return ['gross', 'net'].includes(String(trade.pnl_basis)) &&
    typeof trade.pnl === 'number' && Number.isFinite(trade.pnl) &&
    typeof trade.exit_price === 'number' && Number.isFinite(trade.exit_price) && trade.exit_price > 0 &&
    Number.isFinite(Date.parse(String(trade.closed_at)));
  return true;
}
export async function applyPaperObservation(userId: string, tradeId: string, quote: PaperQuote, manualClose = false, expectedPair?: string): Promise<PaperObservationResult> {
  tradeId = validateOperationId(tradeId);
  if (!userId || !expectedPair || (quote as PaperQuote & { pair?: unknown }).pair !== expectedPair ||
      quote.source !== 'binance_aggTrades' || !Number.isFinite(quote.price) || quote.price <= 0 ||
      !Number.isSafeInteger(quote.observed_at) || quote.observed_at < Date.now() - 120000 || quote.observed_at > Date.now() + 5000) {
    throw new Error('Invalid or stale paper observation');
  }
  const { data, error } = await createServiceClient().rpc('midas_apply_paper_observation', {
    p_user_id: userId, p_trade_id: tradeId, p_price: quote.price,
    p_observed_at: new Date(quote.observed_at).toISOString(), p_manual_close: manualClose,
  }).abortSignal(AbortSignal.timeout(8000));
  if (error || !data || typeof data !== 'object') throw new Error('Paper observation unconfirmed; retry the same trade');
  const result = data as PaperObservationResult;
  if (result.trade?.id !== tradeId || result.trade?.user_id !== userId || result.trade?.pair !== expectedPair || result.trade?.is_paper_trade !== true ||
      !validTradeAmounts(result.trade) || !['open', 'closed'].includes(String(result.trade.status)) || typeof result.replayed !== 'boolean' || !Array.isArray(result.actions) ||
      result.actions.some(a => a.position_id !== tradeId || !['close_manual', 'close_sl', 'close_tp', 'close_trailing', 'move_breakeven', 'update_trailing'].includes(a.action))) {
    throw new Error('Invalid paper observation receipt; reconciliation required');
  }
  return result;
}

/** A closed position is reconciled without obtaining a new market quote.
 * Sentinel inputs cannot close an open row; the SQL replay branch is first. */
export async function closePaperPosition(userId: string, tradeId: string): Promise<PaperObservationResult> {
  tradeId = validateOperationId(tradeId);
  const client = createServiceClient();
  const { data: trade, error } = await client.from('trades').select('id, user_id, pair, status, is_paper_trade')
    .eq('user_id', userId).eq('id', tradeId).eq('is_paper_trade', true).maybeSingle();
  if (error || !trade || trade.user_id !== userId || trade.is_paper_trade !== true) throw new Error('Paper position unavailable');
  if (trade.status === 'closed') {
    const { data, error: replayError } = await client.rpc('midas_apply_paper_observation', {
      p_user_id: userId, p_trade_id: tradeId, p_price: 0, p_observed_at: null, p_manual_close: true,
    }).abortSignal(AbortSignal.timeout(8000));
    if (replayError || data?.trade?.id !== tradeId || data.trade.user_id !== userId || data.trade.is_paper_trade !== true ||
        data.trade.pair !== trade.pair || !validTradeAmounts(data.trade) || data.trade.status !== 'closed' || data.replayed !== true || !Array.isArray(data.actions) || data.actions.length) {
      throw new Error('Paper close unconfirmed; reconcile the same trade');
    }
    return data as PaperObservationResult;
  }
  if (trade.status !== 'open') throw new Error('Paper position unavailable');
  const quote = await fetchPaperQuote(trade.pair);
  if (!quote) throw new Error('Fresh market observation unavailable');
  return applyPaperObservation(userId, tradeId, quote, true, trade.pair);
}
