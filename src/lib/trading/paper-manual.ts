import { createServiceClient } from '@/lib/supabase/server';
import { fetchPaperQuote } from '@/lib/exchange/binance-public';
import type { CoordinatorDecision } from '@/lib/agents/types';
import { executeTrade } from './trade-executor';
import { paperFailure, parsePaperReceipt, type TradeResult } from './paper-outcome';
import { validateOperationId } from './paper-validation';

export interface ManualPaperInput {
  operation_id: string;
  pair: string;
  side: 'buy' | 'sell';
  quoteAmount: number;
  stopLossPct?: number;
  takeProfitPct?: number;
}

/** The raw user intent is part of the durable request, never reconstructed from
 * a newer quote when recovering an already committed operation. */
export async function executeManualPaperTrade(input: ManualPaperInput, userId: string): Promise<TradeResult> {
  let operationId: string;
  try { operationId = validateOperationId(input?.operation_id); }
  catch { return paperFailure('A stable operation UUID is required', null); }
  const intent = { pair: input.pair, side: input.side, quoteAmount: input.quoteAmount,
    stopLossPct: input.stopLossPct ?? null, takeProfitPct: input.takeProfitPct ?? null };
  if (!userId || !/^[A-Z0-9]{2,20}\/USDT$/.test(intent.pair) || intent.pair === 'USDT/USDT' ||
      !['buy', 'sell'].includes(intent.side) || !Number.isFinite(intent.quoteAmount) || intent.quoteAmount <= 0 ||
      !Number.isFinite(intent.stopLossPct) || !Number.isFinite(intent.takeProfitPct) ||
      intent.stopLossPct === null || intent.takeProfitPct === null || intent.stopLossPct < 0.1 || intent.stopLossPct > 15 ||
      intent.takeProfitPct <= 0 || intent.takeProfitPct > 100 || intent.takeProfitPct / intent.stopLossPct < 1.5) {
    return paperFailure('Invalid paper intent; explicit stop and target are required', operationId);
  }
  try {
    const { data, error } = await createServiceClient().from('trade_execution_intents')
      .select('execution_mode, request_payload, exchange_response, status').eq('user_id', userId)
      .eq('idempotency_key', operationId).maybeSingle();
    if (error) return paperFailure('Paper receipt lookup unavailable; reconcile this operation', operationId, true);
    if (data) {
      const saved = data.request_payload?.decision?.manual_intent;
      if (data.execution_mode !== 'paper' || !saved || Object.entries(intent).some(([key, value]) => saved[key] !== value)) {
        return paperFailure('Operation identifier already belongs to a different request', operationId);
      }
      if (data.status !== 'confirmed') return paperFailure('Operation requires reconciliation', operationId, true);
      return { ...parsePaperReceipt(data.exchange_response, operationId), replayed: true };
    }
  } catch { return paperFailure('Paper receipt lookup unavailable; reconcile this operation', operationId, true); }
  try {
    const quote = await fetchPaperQuote(intent.pair);
    if (!quote || (quote as typeof quote & { pair?: unknown }).pair !== intent.pair || quote.source !== 'binance_aggTrades' ||
        !Number.isFinite(quote.price) || quote.price <= 0 || !Number.isSafeInteger(quote.observed_at) ||
        quote.observed_at < Date.now() - 120000 || quote.observed_at > Date.now() + 5000) {
      return paperFailure('Fresh market observation unavailable', operationId);
    }
    const direction = intent.side === 'buy' ? 1 : -1;
    const decision: CoordinatorDecision & { manual_intent: typeof intent; observed_at: number; price_source: string } = {
      action: intent.side, pair: intent.pair, entry_price: quote.price,
      stop_loss: quote.price * (1 - direction * intent.stopLossPct / 100),
      take_profit: quote.price * (1 + direction * intent.takeProfitPct / 100),
      position_size_pct: 1, confidence: 1, composite_score: 0,
      risk_reward_ratio: intent.takeProfitPct / intent.stopLossPct, strategy: 'manual',
      reasoning: 'User educational simulation; public observation is not an executable quote',
      agent_results: [], approved_by_shield: false, created_at: Date.now(),
      manual_intent: intent, observed_at: quote.observed_at, price_source: quote.source,
    };
    return await executeTrade(decision, userId, { operationId, quoteAmount: intent.quoteAmount });
  } catch { return paperFailure('Paper preparation unavailable; retain this operation identifier', operationId, true); }
}
