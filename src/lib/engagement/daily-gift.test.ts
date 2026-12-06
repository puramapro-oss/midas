import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeStreak,
  isConsecutiveDay,
  alreadyClaimedToday,
  pickGift,
  GIFT_TABLE,
} from './daily-gift.ts';

test('computeStreak: premier claim (jamais réclamé) = streak 1', () => {
  assert.equal(computeStreak(null, 0, new Date('2026-09-26T10:00:00Z')), 1);
});

test('computeStreak: claim la veille = streak incrémenté', () => {
  const now = new Date('2026-09-26T10:00:00Z');
  const yesterday = new Date('2026-09-25T09:00:00Z');
  assert.equal(computeStreak(yesterday, 5, now), 6);
});

test('computeStreak: claim il y a 2 jours = streak reset à 1', () => {
  const now = new Date('2026-09-26T10:00:00Z');
  const twoDaysAgo = new Date('2026-09-24T09:00:00Z');
  assert.equal(computeStreak(twoDaysAgo, 5, now), 1);
});

test('isConsecutiveDay: faux si claim déjà fait aujourd\'hui (même jour)', () => {
  const now = new Date('2026-09-26T20:00:00Z');
  const today = new Date('2026-09-26T08:00:00Z');
  assert.equal(isConsecutiveDay(today, now), false);
});

test('alreadyClaimedToday: true si dernier claim = même jour calendaire', () => {
  // Dates construites en heure locale (pas de parsing ISO 'Z') pour éviter
  // tout décalage de fuseau horaire faussant le jour calendaire du test.
  const now = new Date(2026, 8, 26, 23, 59);
  const earlierToday = new Date(2026, 8, 26, 0, 1);
  assert.equal(alreadyClaimedToday(earlierToday, now), true);
});

test('alreadyClaimedToday: false si dernier claim = hier', () => {
  const now = new Date(2026, 8, 26, 0, 30);
  const yesterday = new Date(2026, 8, 25, 23, 50);
  assert.equal(alreadyClaimedToday(yesterday, now), false);
});

test('pickGift: rand=0 retourne toujours le premier élément de la table (poids>0)', () => {
  const gift = pickGift(1, 0);
  assert.equal(gift.type, GIFT_TABLE[0].type);
  assert.equal(gift.value, GIFT_TABLE[0].value);
});

test('pickGift: rand=0.999999 retourne le dernier élément (couverture de la somme des poids)', () => {
  const gift = pickGift(1, 0.999999);
  const last = GIFT_TABLE[GIFT_TABLE.length - 1];
  assert.equal(gift.type, last.type);
  assert.equal(gift.value, last.value);
});

test('pickGift: streak>=7 exclut les petits gains "points" (garantie palier)', () => {
  for (let i = 0; i < 50; i++) {
    const gift = pickGift(7, i / 50);
    if (gift.type === 'points') {
      assert.ok(parseInt(gift.value) >= 20, `points<20 ne devrait pas sortir en streak>=7, reçu ${gift.value}`);
    }
  }
});

// --- Simulation de la race condition corrigée (claim-first sur contrainte UNIQUE) ---
test('claim-first simulé : 2 requêtes concurrentes ne créditent qu\'une seule fois', async () => {
  // Fake table daily_gifts avec contrainte UNIQUE(user_id, gift_date) simulée en mémoire.
  const claimed = new Set<string>();
  let rewardsGranted = 0;

  function fakeInsertClaim(userId: string, giftDate: string): { ok: boolean } {
    const key = `${userId}|${giftDate}`;
    if (claimed.has(key)) return { ok: false }; // 23505 simulé
    claimed.add(key);
    return { ok: true };
  }

  async function claimDailyGiftFixed(userId: string, giftDate: string) {
    // ORDRE CORRECT (post-fix) : le claim atomique arrive AVANT tout octroi.
    const claim = fakeInsertClaim(userId, giftDate);
    if (!claim.ok) return { claimed: false };
    rewardsGranted += 1; // simulateur des inserts point_transactions/user_coupons/lottery_tickets
    return { claimed: true };
  }

  const userId = 'user-1';
  const today = '2026-09-26';

  const [r1, r2] = await Promise.all([
    claimDailyGiftFixed(userId, today),
    claimDailyGiftFixed(userId, today),
  ]);

  const successes = [r1, r2].filter((r) => r.claimed).length;
  assert.equal(successes, 1, 'exactement 1 des 2 requêtes concurrentes doit réussir le claim');
  assert.equal(rewardsGranted, 1, 'la récompense ne doit être créditée qu\'une seule fois');
});

test('claim-first simulé : reproduit le bug si on remet l\'ancien ordre (check-then-act)', async () => {
  // Ce test documente le bug d'origine : si le claim (insert) arrive APRÈS
  // l'octroi de récompense au lieu d'avant, la double-récompense revient.
  let rewardsGranted = 0;
  const claimed = new Set<string>();

  async function claimDailyGiftBuggy(userId: string, giftDate: string) {
    // ORDRE BUGUÉ (reproduit route.ts avant fix) : la récompense est
    // octroyée AVANT toute tentative de verrou -> les 2 appels concurrents
    // passent le "check" JS avant que l'un ou l'autre n'écrive quoi que ce soit.
    const alreadyClaimedByCheck = false; // simulateur du check JS non atomique, toujours faux ici (race gagnée)
    if (alreadyClaimedByCheck) return { claimed: false };
    rewardsGranted += 1;
    claimed.add(`${userId}|${giftDate}`);
    return { claimed: true };
  }

  const [r1, r2] = await Promise.all([
    claimDailyGiftBuggy('user-2', '2026-09-26'),
    claimDailyGiftBuggy('user-2', '2026-09-26'),
  ]);

  assert.equal([r1, r2].filter((r) => r.claimed).length, 2, 'bug reproduit : les 2 requêtes passent');
  assert.equal(rewardsGranted, 2, 'bug reproduit : récompense créditée 2 fois');
});
