// =============================================================================
// MIDAS — Trade Executor
// Execute educational paper trades with a full audit trail
// =============================================================================

import type { CoordinatorDecision } from '@/lib/agents/types';
import { createServiceClient } from '@/lib/supabase/server';
import { simulate } from './pre-trade-simulation';
import { executePaperTrade } from './paper-trading-engine';
import { checkIdempotency, clearIdempotency, acquireUserDecisionLock, releaseUserDecisionLock } from './idempotency';

export type { TradeResult } from './paper-outcome';
import { paperFailure, type TradeResult } from './paper-outcome';
import { findPaperExecution, type PaperExecutionOptions } from './paper-trading-engine';
import { validateOperationId, validatePaperDecision } from './paper-validation';

// Décision Tissma D2=A (2026-09-05), contrat check-niyama-decisions.mjs :
// MIDAS reste en simulation éducative — aucun ordre vers un exchange, même
// testnet, n'est envoyé depuis cet exécuteur. La route HTTP (/api/trade/*)
// est 403 D2=A par le middleware ; cette garde interne empêche tout
// contournement par un appel direct à la fonction.
export async function executeTrade(
  decision: CoordinatorDecision,
  userId: string,
  options: PaperExecutionOptions,
): Promise<TradeResult> {
  let operationId: string;
  try { operationId = validateOperationId(options?.operationId); }
  catch { return paperFailure('A stable operation UUID is required', null); }
  options = { ...options, operationId };
  // Receipt lookup precedes changing market/risk checks and advisory Redis locks.
  try {
    const receipt = await findPaperExecution(decision, userId, options);
    if (receipt) return receipt;
  } catch { return paperFailure('Paper receipt lookup unavailable; reconcile this operation', operationId, true); }
  const invalid = validatePaperDecision(decision);
  if (invalid.length) return paperFailure(invalid.join('; '), operationId);
  const side = decision.action as 'buy' | 'sell';
  let pairLockToken: string | null = null;
  let decisionLockToken: string | null = null;
  let persistenceStarted = false;
  try {
    // Preserve M3 SET NX EX and per-account serialization. SQL is authoritative
    // even when a Redis TTL expires while a request is still in flight.
    const pairLock = await checkIdempotency(userId, decision.pair, side);
    if (pairLock.duplicate) {
      return paperFailure('Duplicate or concurrent submission; reconcile the same operation', operationId, true);
    }
    pairLockToken = pairLock.token;
    decisionLockToken = await acquireUserDecisionLock(userId);
    if (!decisionLockToken) return paperFailure('Another decision is in progress; retry this operation', operationId);
    const simulation = await simulate(decision, userId, options.quoteAmount);
    if (!simulation || typeof simulation.passed !== 'boolean' || !Array.isArray(simulation.reasons)) {
      return paperFailure('Invalid paper validation acknowledgement; no execution submitted', operationId);
    }
    if (!simulation.passed) {
      try {
        await logAudit(createServiceClient(), userId, decision, 'blocked_by_simulation', simulation.reasons);
      } catch {
        return paperFailure('Simulation blocked; audit unavailable', operationId);
      }
      return paperFailure(`Pre-trade simulation failed: ${simulation.reasons.join('; ')}`, operationId);
    }
    // Preserve the original request (including an omitted quote) for replay.
    // The database recomputes sizing and all account-dependent limits under lock.
    persistenceStarted = true;
    return await executePaperTrade(decision, userId, options);
  } catch {
    return paperFailure(persistenceStarted ? 'Paper execution requires reconciliation' : 'Paper validation unavailable', operationId, persistenceStarted);
  } finally {
    // Never release the pair guard after an unknown commit outcome. A retry
    // consults the durable receipt first; it does not invent a second operation.
    if (pairLockToken && !persistenceStarted) await clearIdempotency(userId, decision.pair, side, pairLockToken).catch(() => undefined);
    if (decisionLockToken) await releaseUserDecisionLock(userId, decisionLockToken).catch(() => undefined);
  }
}

async function logAudit(
  supabase: ReturnType<typeof createServiceClient>,
  userId: string,
  decision: CoordinatorDecision,
  action: string,
  details: string[]
): Promise<void> {
  const { error } = await supabase.from('trade_audit_logs').insert({
    user_id: userId,
    action,
    symbol: decision.pair,
    side: decision.action,
    confidence: decision.confidence,
    entry_price: decision.entry_price,
    stop_loss: decision.stop_loss,
    take_profit: decision.take_profit,
    position_size_pct: decision.position_size_pct,
    strategy: decision.strategy,
    details: { failures: details, reasoning: decision.reasoning },
    created_at: new Date().toISOString(),
  });
  if (error) throw new Error('Audit unavailable');
}
