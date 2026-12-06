// =============================================================================
// MIDAS — pnl consistency (pure)
// Extrait de reconciliation.ts pour rester testable sans charger next/headers
// (via supabase/server.ts) au moment du simple import du module.
// =============================================================================

/**
 * Le pnl stocké doit correspondre à la formule attendue (side/entry/exit/
 * quantity), à 1% de tolérance (arrondis cumulés).
 */
export function isPnlConsistent(
  side: string,
  entryPrice: number,
  exitPrice: number,
  quantity: number,
  storedPnl: number
): boolean {
  if (entryPrice <= 0 || exitPrice <= 0 || quantity <= 0) return true; // non évaluable
  const expectedPnl =
    side === 'buy' ? (exitPrice - entryPrice) * quantity : (entryPrice - exitPrice) * quantity;
  const tolerance = Math.max(0.01, Math.abs(expectedPnl) * 0.01);
  return Math.abs(expectedPnl - storedPnl) <= tolerance;
}
