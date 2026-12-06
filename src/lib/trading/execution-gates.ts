// =============================================================================
// MIDAS — Execution Gates (M3)
// Logique pure des gardes fail-closed de pre-trade-simulation.ts (kill-switch,
// latence décision, fraîcheur prix, idempotence) — extraite pour être testable
// sans mock réseau/DB. simulate() ne fait que l'I/O et appelle ces fonctions.
// =============================================================================

import { MAX_DECISION_LATENCY_MS, MAX_PRICE_STALENESS_MS } from '../constants/risk.ts';

export interface GateResult {
  passed: boolean;
  reason: string;
}

const PASS: GateResult = { passed: true, reason: '' };

/**
 * Incertitude = aucune exécution : `settings` null/erreur est traité comme
 * un arrêt actif, pas comme "pas d'arrêt".
 */
export function checkKillSwitch(
  settings: { trading_halted: boolean; halted_reason: string | null } | null
): GateResult {
  if (!settings || typeof settings.trading_halted !== 'boolean') {
    return { passed: false, reason: 'Kill-switch state unavailable — execution blocked (fail-closed)' };
  }
  if (settings.trading_halted) {
    return { passed: false, reason: `Trading halted by admin: ${settings.halted_reason ?? 'no reason given'}` };
  }
  return PASS;
}

export function checkDecisionLatency(createdAtMs: number, nowMs: number): GateResult {
  if (!Number.isFinite(createdAtMs) || createdAtMs <= 0 || !Number.isFinite(nowMs) || nowMs <= 0) {
    return { passed: false, reason: 'Invalid decision latency timestamp — rejected' };
  }
  const ageMs = nowMs - createdAtMs;
  if (ageMs > MAX_DECISION_LATENCY_MS || ageMs < 0) {
    return {
      passed: false,
      reason: `Decision latency ${ageMs}ms exceeds ${MAX_DECISION_LATENCY_MS}ms — stale decision rejected`,
    };
  }
  return PASS;
}

export function checkPriceStaleness(lastCandleTimestampMs: number, nowMs: number): GateResult {
  if (!Number.isFinite(lastCandleTimestampMs) || lastCandleTimestampMs <= 0 || !Number.isFinite(nowMs) || nowMs <= 0) {
    return { passed: false, reason: 'Invalid market timestamp — freshness unavailable' };
  }
  const stalenessMs = nowMs - lastCandleTimestampMs;
  if (stalenessMs < 0 || stalenessMs > MAX_PRICE_STALENESS_MS) {
    return {
      passed: false,
      reason: `Market data is stale (${Math.round(stalenessMs / 1000)}s old, max ${Math.round(MAX_PRICE_STALENESS_MS / 1000)}s) — rejected`,
    };
  }
  return PASS;
}

/**
 * `isDuplicateOrUnknown` couvre à la fois "doublon détecté" et "Redis a levé
 * une erreur" — les deux sont déjà fusionnés par l'appelant (fail-closed :
 * une incertitude sur l'idempotence est traitée comme un doublon).
 */
export function checkIdempotencyResult(isDuplicateOrUnknown: boolean): GateResult {
  if (isDuplicateOrUnknown) {
    return { passed: false, reason: 'Duplicate or concurrent trade request detected — rejected (idempotency)' };
  }
  return PASS;
}
