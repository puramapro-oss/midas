// Educational execution only. The database commits the trade, audit and receipt
// together and replays the stored receipt for the same operation identifier.
import type { CoordinatorDecision } from '@/lib/agents/types';
import { createServiceClient } from '@/lib/supabase/server';
import type { TradeResult } from './paper-outcome';
import { samePaperRequest, validateOperationId, validatePaperDecision } from './paper-validation';
import { parsePaperReceipt, paperFailure } from './paper-outcome';

// Shared with the close route and verified against the atomic SQL function.
export { PAPER_FEE_RATE } from './paper-risk';
export interface PaperExecutionOptions {
  operationId: string;
  quoteAmount?: number;
  dailyLimit?: number;
  maxPositions?: number;
}

export async function findPaperExecution(
  decision: CoordinatorDecision, userId: string, options: PaperExecutionOptions,
): Promise<TradeResult | null> {
  options = { ...options, operationId: validateOperationId(options.operationId) };
  const { data, error } = await createServiceClient().from('trade_execution_intents')
    .select('execution_mode, purpose, trade_id, request_payload, exchange_response, status')
    .eq('user_id', userId)
    .eq('idempotency_key', options.operationId)
    .maybeSingle();
  if (error !== null) throw new Error('Paper receipt lookup unavailable');
  // Only an explicit null row from a successful lookup proves absence.
  if (data === null) return null;
  if (!data || typeof data !== 'object' || Array.isArray(data) ||
      typeof data.execution_mode !== 'string' || (data.purpose !== 'open' && data.purpose !== 'close')) {
    throw new Error('Invalid paper intent lookup');
  }
  if (data.execution_mode !== 'paper' || data.purpose !== 'open') {
    return paperFailure('Operation identifier already belongs to a different request', options.operationId);
  }
  if (!data.request_payload || typeof data.request_payload !== 'object' || Array.isArray(data.request_payload)) {
    throw new Error('Missing paper request payload');
  }
  if (!samePaperRequest(data.request_payload, decision, options.quoteAmount)) {
    return paperFailure('Operation identifier already belongs to a different request', options.operationId);
  }
  if (data.status !== 'confirmed') return paperFailure('Operation requires reconciliation', options.operationId, true);
  const receipt = parsePaperReceipt(data.exchange_response, options.operationId);
  // The intent's foreign key and its stored receipt must identify the same trade.
  if (data.trade_id !== receipt.trade_id) throw new Error('Paper receipt trade identity mismatch');
  return { ...receipt, replayed: true };
}

export async function executePaperTrade(
  decision: CoordinatorDecision, userId: string, options: PaperExecutionOptions,
): Promise<TradeResult> {
  let operationId: string;
  try { operationId = validateOperationId(options?.operationId); }
  catch { return paperFailure('A stable operation UUID is required', null); }
  const invalid = validatePaperDecision(decision);
  if (invalid.length) return paperFailure(invalid.join('; '), operationId);
  if (options.quoteAmount !== undefined && (!Number.isFinite(options.quoteAmount) || options.quoteAmount <= 0)) {
    return paperFailure('Invalid requested quote amount', operationId);
  }
  try {
    options = { ...options, operationId };
    const { data, error } = await createServiceClient().rpc('midas_execute_paper_trade', {
      p_user_id: userId,
      p_operation_id: options.operationId,
      p_decision: decision,
      p_quote_amount: options.quoteAmount ?? null,
      p_daily_limit: options.dailyLimit ?? 5,
      p_max_positions: options.maxPositions ?? 3,
    });
    // These explicit guard errors are raised before insertion and rolled back
    // by PostgREST. They are a known refusal, not an ambiguous transport failure.
    if (error?.code === 'PT409' && [
      'Daily paper loss budget reached', 'Weekly paper loss budget reached', 'Monthly paper loss budget reached',
      'Paper execution risk/reward below minimum',
    ].includes(error.message)) return paperFailure(error.message, options.operationId);
    // A transport error can occur after COMMIT. Never claim that nothing was
    // saved, and never manufacture a new operation identifier for a retry.
    if (error !== null) return paperFailure('Paper execution unconfirmed; retry only with the same operation identifier', options.operationId, true);
    return parsePaperReceipt(data, options.operationId);
  } catch {
    return paperFailure('Paper execution requires reconciliation', operationId, true);
  }
}
