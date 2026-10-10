// =============================================================================
// MIDAS — Trade Executor
// Execute educational paper trades with a full audit trail
// =============================================================================

import type { CoordinatorDecision } from '@/lib/agents/types';
import { createServiceClient } from '@/lib/supabase/server';
import { simulate } from './pre-trade-simulation';
import { executePaperTrade } from './paper-trading-engine';
import { checkIdempotency, clearIdempotency, acquireUserDecisionLock, releaseUserDecisionLock } from './idempotency';

export interface TradeResult {
  success: boolean;
  trade_id: string | null;
  order_id: string | null;
  executed_price: number;
  executed_quantity: number;
  fees: number;
  slippage_pct: number;
  is_paper: boolean;
  error: string | null;
  timestamp: number;
  audit_error?: string;
  quota_exceeded?: boolean;
}

// Décision Tissma D2=A (2026-09-05), contrat check-niyama-decisions.mjs :
// MIDAS reste en simulation éducative — aucun ordre vers un exchange, même
// testnet, n'est envoyé depuis cet exécuteur. La route HTTP (/api/trade/*)
// est 403 D2=A par le middleware ; cette garde interne empêche tout
// contournement par un appel direct à la fonction.
export async function executeTrade(
  decision: CoordinatorDecision,
  userId: string,
  options: { quoteAmount?: number } = {},
): Promise<TradeResult> {
  const timestamp = Date.now();
  const supabase = createServiceClient();
  const side = decision.action === 'sell' ? 'sell' : 'buy';

  try {
    // 0. Idempotency — un double-clic ou un retry client après timeout réseau
    //    ne doit jamais ouvrir deux positions pour la même intention de trade.
    //    Le verrou est posé pour le reste de la fenêtre TTL sur un succès ;
    //    il est levé immédiatement sur tout échec pour autoriser un retry légitime.
    if (decision.action !== 'hold') {
      const isDuplicate = await checkIdempotency(userId, decision.pair, side);
      if (isDuplicate) {
        await logAudit(supabase, userId, decision, 'blocked_duplicate', []);
        return failResult('Duplicate submission detected — identical trade already in flight', timestamp);
      }
    }

    // 0.b Per-user decision lock — simulate()'s risk gates (L6/L7/L8) read a
    //     snapshot of open positions/history; two concurrent decisions for
    //     the SAME user on DIFFERENT pairs/sides (so NOT caught by the
    //     idempotency check above) would both read that snapshot as valid
    //     even though executing both together can breach a portfolio-wide
    //     cap (e.g. L8 total exposure) that neither decision breaches alone.
    //     Fail-closed if the lock is already held: reject rather than queue.
    let decisionLockHeld = false;
    if (decision.action !== 'hold') {
      decisionLockHeld = await acquireUserDecisionLock(userId);
      if (!decisionLockHeld) {
        await clearIdempotency(userId, decision.pair, side);
        return failResult('Another trade decision is already being processed for this user — retry shortly', timestamp);
      }
    }

    try {
      // 1. Pre-trade simulation — pipeline Shield complet (profil, limites,
      //    positions ouvertes, circuit breaker 30j, crash-protection BTC).
      //    Source unique du gate risque : ne PAS dupliquer les requêtes ici.
      const simResult = await simulate(decision, userId, options.quoteAmount);

      if (!simResult.passed) {
        await logAudit(supabase, userId, decision, 'blocked_by_simulation', simResult.reasons);
        if (decision.action !== 'hold') await clearIdempotency(userId, decision.pair, side);
        return failResult(`Pre-trade simulation failed: ${simResult.reasons.join('; ')}`, timestamp);
      }

      // 2. Exécution paper uniquement
      const paperResult = await executePaperTrade(decision, userId, simResult.quote_amount ?? options.quoteAmount);
      if (!paperResult.success) {
        await logAudit(supabase, userId, decision, 'paper_execution_failed', [paperResult.error ?? 'Paper execution failed']);
        if (decision.action !== 'hold') await clearIdempotency(userId, decision.pair, side);
        return paperResult;
      }
      // The persisted result must survive a diagnostic audit failure: retrying an
      // apparently failed execution would otherwise open a second position.
      try {
        await logAudit(supabase, userId, decision, 'paper_executed', []);
      } catch {
        return { ...paperResult, audit_error: 'Execution persisted; audit unavailable' };
      }
      return paperResult;
    } finally {
      if (decisionLockHeld) await releaseUserDecisionLock(userId).catch(() => undefined);
    }
  } catch (err) {
    if (decision.action !== 'hold') await clearIdempotency(userId, decision.pair, side);
    const message = err instanceof Error ? err.message : 'Unknown execution error';
    return failResult(message, timestamp);
  }
}

function failResult(error: string, timestamp: number): TradeResult {
  return {
    success: false,
    trade_id: null,
    order_id: null,
    executed_price: 0,
    executed_quantity: 0,
    fees: 0,
    slippage_pct: 0,
    is_paper: true,
    error,
    timestamp,
  };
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
