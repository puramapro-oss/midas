// V1 retired on 2026-07-14. Never treat a retired source as an empty calendar.
// Canonical migration: https://coinmarketcal.com/developer/docs/migration-v1
// V2 needs a new verified contract (slugs, estimated dates, nullable tier fields).
import { unavailableRead, assertFinite } from './provider-validation';

export interface CryptoEvent {
  id: string;
  title: string;
  coins: Array<{ id: string; symbol: string; name: string }>;
  date_event: string;
  categories: string[];
  source: string;
  is_hot: boolean;
  vote_count: number;
  positive_vote_count: number;
  confidence_pct: number;
  description: string;
}

/** Explicit unavailable until the V2 source/entitlement contract is integrated. */
export async function getUpcomingEvents(_coins?: string[]): Promise<CryptoEvent[]> {
  unavailableRead('retired_endpoint');
}

/**
 * Evalue l'impact potentiel d'un evenement sur le prix.
 */
export function assessEventImpact(event: CryptoEvent): {
  impact: 'high' | 'medium' | 'low';
  sentiment: 'bullish' | 'bearish' | 'neutral';
  daysUntil: number;
} {
  assertFinite(Date.parse(event.date_event));
  assertFinite(event.vote_count, 0); assertFinite(event.positive_vote_count, 0); assertFinite(event.confidence_pct, 0);
  if (event.positive_vote_count > event.vote_count || event.confidence_pct > 100) unavailableRead('invalid_payload');
  const daysUntil = Math.max(
    0,
    Math.floor(
      (new Date(event.date_event).getTime() - Date.now()) / (1000 * 60 * 60 * 24)
    )
  );

  const highImpactCategories = ['Halving', 'Hard Fork', 'Upgrade', 'Regulation', 'Macro'];
  const bearishCategories = ['Token Burn', 'Delisting', 'Regulation'];

  const isHighImpact =
    event.categories.some((c) => highImpactCategories.includes(c)) || event.is_hot;
  const isBearish = event.categories.some((c) => bearishCategories.includes(c));

  const positiveRatio =
    event.vote_count > 0 ? event.positive_vote_count / event.vote_count : 0.5;

  let impact: 'high' | 'medium' | 'low' = 'low';
  if (isHighImpact || event.confidence_pct > 80) {
    impact = 'high';
  } else if (event.vote_count > 500 || event.confidence_pct > 50) {
    impact = 'medium';
  }

  let sentiment: 'bullish' | 'bearish' | 'neutral' = 'neutral';
  if (isBearish || positiveRatio < 0.3) {
    sentiment = 'bearish';
  } else if (positiveRatio > 0.6) {
    sentiment = 'bullish';
  }

  return { impact, sentiment, daysUntil };
}
