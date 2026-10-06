// =============================================================================
// MIDAS — Risk Agent Constants (MIDAS SHIELD)
// =============================================================================

import type { MarketRegime } from '@/lib/agents/types';

export const MAX_DAILY_TRADES = 10;
export const MAX_OPEN_POSITIONS = 5;
export const MAX_DRAWDOWN_PCT = 15; // brief : total
export const MAX_DAILY_DRAWDOWN_PCT = 3; // brief : journalier
export const MAX_WEEKLY_DRAWDOWN_PCT = 7; // brief : hebdo
export const MAX_POSITION_SIZE_PCT = 5;
export const MIN_RISK_REWARD_RATIO = 2.0; // brief : R/R minimum 1:2
export const MAX_SPREAD_PCT = 0.5;
export const MIN_CONFIDENCE = 0.4;
export const MIN_COMPOSITE_SCORE = 0.2;
export const MAX_CORRELATION = 0.9; // brief : seuil 90%

// --- M3 Risk Hardening (2026-10-07) ---
// Plafond d'exposition totale du portefeuille (toutes positions ouvertes,
// toutes paires confondues). L6 (risk-levels.ts) ne plafonne que par
// symbole (20%) ; ce plafond ferme le trou "5 positions à 19% = 95%".
export const MAX_TOTAL_EXPOSURE_PCT = 60;
// Latence max tolérée entre la construction d'une CoordinatorDecision et son
// exécution réelle. Au-delà, la décision est jugée périmée (prix a pu
// bouger, le contexte a pu changer) — rejet fail-closed, pas de valeur par
// défaut permissive.
export const MAX_DECISION_LATENCY_MS = 10_000;
// Fraîcheur max des données de marché utilisées pour la crash-protection
// (bougies 1m) avant de les considérer périmées et de bloquer le gate.
export const MAX_PRICE_STALENESS_MS = 5 * 60 * 1000;

export const REGIME_POSITION_LIMITS: Record<MarketRegime, number> = {
  strong_bull: 5,
  weak_bull: 3,
  ranging: 2,
  weak_bear: 2,
  strong_bear: 1.5,
  crash: 0,
  high_volatility: 1.5,
  low_volatility: 4,
};

export const REGIME_LEVERAGE_LIMITS: Record<MarketRegime, number> = {
  strong_bull: 5,
  weak_bull: 3,
  ranging: 2,
  weak_bear: 2,
  strong_bear: 1,
  crash: 1,
  high_volatility: 1,
  low_volatility: 5,
};
