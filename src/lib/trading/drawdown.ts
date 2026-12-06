// =============================================================================
// MIDAS SHIELD — Drawdown (L9)
// Calcule le drawdown depuis un pic d'equity, sur la fenêtre d'historique
// fournie par l'appelant (pre-trade-simulation.ts fournit les trades clôturés
// des 30 derniers jours — même fenêtre déjà utilisée par L4/L7). Le drawdown
// "total" ci-dessous est donc un drawdown glissant 30j, pas depuis la
// création du compte (nécessiterait une requête d'historique illimité) —
// compromis documenté, cf ERRORS.md.
// =============================================================================

export interface EquityPoint {
  pnl: number;
  closed_at: number;
}

export interface DrawdownSnapshot {
  peak_capital_usd: number;
  current_capital_usd: number;
  total_drawdown_pct: number;
  daily_drawdown_pct: number;
  weekly_drawdown_pct: number;
}

export function computeDrawdown(
  baseCapitalUsd: number,
  closedTrades: EquityPoint[]
): DrawdownSnapshot {
  const now = Date.now();
  const dayAgo = now - 24 * 60 * 60 * 1000;
  const weekAgo = now - 7 * 24 * 60 * 60 * 1000;

  const sorted = [...closedTrades].sort((a, b) => a.closed_at - b.closed_at);

  let equity = baseCapitalUsd;
  let peak = baseCapitalUsd;
  let equityAtDayStart = baseCapitalUsd;
  let equityAtWeekStart = baseCapitalUsd;
  let sawDayStart = false;
  let sawWeekStart = false;

  for (const point of sorted) {
    if (!sawDayStart && point.closed_at >= dayAgo) {
      equityAtDayStart = equity;
      sawDayStart = true;
    }
    if (!sawWeekStart && point.closed_at >= weekAgo) {
      equityAtWeekStart = equity;
      sawWeekStart = true;
    }
    equity += point.pnl;
    if (equity > peak) peak = equity;
  }

  if (!sawDayStart) equityAtDayStart = equity;
  if (!sawWeekStart) equityAtWeekStart = equity;

  const pctDrop = (from: number, to: number): number =>
    from > 0 ? Math.max(0, ((from - to) / from) * 100) : 0;

  return {
    peak_capital_usd: peak,
    current_capital_usd: equity,
    total_drawdown_pct: pctDrop(peak, equity),
    daily_drawdown_pct: pctDrop(equityAtDayStart, equity),
    weekly_drawdown_pct: pctDrop(equityAtWeekStart, equity),
  };
}
