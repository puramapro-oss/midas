/**
 * Logique pure du cadeau quotidien MIDAS — extraite de la route API pour être
 * testable sans DB (cf src/app/api/daily-gift/route.ts).
 *
 * R1 red team (2026-09-26) : la route faisait un check-then-act pur
 * (lecture profile -> comparaison JS de dates -> ... -> UPDATE) sans aucune
 * garde DB. Deux requêtes concurrentes passaient toutes les deux le check et
 * créditaient CHACUNE des points/coupons/tickets réels. Le fix déplace le
 * verrou dans une contrainte UNIQUE(user_id, gift_date) (migration 009) +
 * claim-first (INSERT tenté AVANT tout octroi de récompense, 23505 = déjà
 * réclamé). Ce fichier ne porte que la logique déterministe (calcul du jour
 * calendaire, du streak, tirage du cadeau) — 0 accès réseau.
 */

export const GIFT_TABLE = [
  { type: 'points', value: '10', weight: 20, label: '+10 points' },
  { type: 'points', value: '15', weight: 15, label: '+15 points' },
  { type: 'points', value: '20', weight: 5, label: '+20 points' },
  { type: 'coupon', value: '5', weight: 15, label: '-5% coupon (7j)' },
  { type: 'coupon', value: '10', weight: 10, label: '-10% coupon (7j)' },
  { type: 'ticket', value: '1', weight: 15, label: '+1 ticket tirage' },
  { type: 'credits', value: '3', weight: 10, label: '+3 crédits IA' },
  { type: 'big_points', value: '50', weight: 3, label: '+50 points' },
  { type: 'big_points', value: '100', weight: 2, label: '+100 points' },
  { type: 'coupon', value: '20', weight: 3, label: '-20% coupon (3j)' },
  { type: 'mega_coupon', value: '50', weight: 2, label: '-50% coupon (24h)' },
] as const;

export type Gift = (typeof GIFT_TABLE)[number];

/** Jour calendaire (Y-M-D, heure locale du serveur) au format comparable. */
export function calendarDay(d: Date): string {
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

export function isSameCalendarDay(a: Date, b: Date): boolean {
  return calendarDay(a) === calendarDay(b);
}

/**
 * true si `lastGift` tombe le jour calendaire précédant `now` (streak
 * consécutif), false sinon (streak cassé ou premier claim).
 */
export function isConsecutiveDay(lastGift: Date, now: Date): boolean {
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  const lastDay = new Date(lastGift.getFullYear(), lastGift.getMonth(), lastGift.getDate());
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return lastDay.getTime() === yesterday.getTime() && lastDay.getTime() < today.getTime();
}

export function computeStreak(
  lastGift: Date | null,
  previousStreak: number,
  now: Date
): number {
  if (!lastGift) return 1;
  return isConsecutiveDay(lastGift, now) ? previousStreak + 1 : 1;
}

/** true si le cadeau du jour a déjà été réclamé (vérif JS informative — le
 * verrou réel se fait côté DB via la contrainte UNIQUE, ce check ne sert
 * qu'à répondre vite sans tenter l'INSERT quand c'est évident). */
export function alreadyClaimedToday(lastGift: Date | null, now: Date): boolean {
  if (!lastGift) return false;
  return isSameCalendarDay(lastGift, now);
}

export function pickGift(streak: number, rand = Math.random()): Gift {
  const table: Gift[] =
    streak >= 7
      ? GIFT_TABLE.filter((g) => !(g.type === 'points' && parseInt(g.value) < 20))
      : [...GIFT_TABLE];

  const totalWeight = table.reduce((sum, g) => sum + g.weight, 0);
  let r = rand * totalWeight;
  for (const gift of table) {
    r -= gift.weight;
    if (r <= 0) return gift;
  }
  return table[0];
}
