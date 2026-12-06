import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { alreadyClaimedToday, computeStreak, pickGift } from '@/lib/engagement/daily-gift';

// GET: check if gift available today
export async function GET() {
  try {
    const supabase = await createClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return NextResponse.json({ error: 'Non autorisé' }, { status: 401, headers: { 'Cache-Control': 'private, no-store' } });

    const { data: profile, error: profileError } = await supabase.schema('midas').from('profiles')
      .select('last_daily_gift, daily_gift_streak')
      .eq('id', user.id).single();

    if (profileError || !profile) return NextResponse.json({ error: 'Cadeau indisponible' }, { status: 503, headers: { 'Cache-Control': 'private, no-store' } });

    const lastGift = profile?.last_daily_gift ? new Date(profile.last_daily_gift) : null;
    const now = new Date();
    const canClaim = !alreadyClaimedToday(lastGift, now);

    return NextResponse.json({
      available: canClaim,
      streak: profile?.daily_gift_streak ?? 0,
      last_claimed: profile?.last_daily_gift,
    }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch {
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}

// POST: claim daily gift
export async function POST() {
  try {
    const supabase = await createClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return NextResponse.json({ error: 'Non autorisé' }, { status: 401, headers: { 'Cache-Control': 'private, no-store' } });

    const { data: profile, error: profileError } = await supabase.schema('midas').from('profiles')
      .select('last_daily_gift, daily_gift_streak, purama_points, purama_points_lifetime, daily_questions_limit, daily_questions_used')
      .eq('id', user.id).single();

    if (profileError || !profile) return NextResponse.json({ error: 'Cadeau indisponible' }, { status: 503, headers: { 'Cache-Control': 'private, no-store' } });

    const lastGift = profile?.last_daily_gift ? new Date(profile.last_daily_gift) : null;
    const now = new Date();

    // Check informatif rapide (évite un aller-retour DB évident) — le VRAI
    // verrou anti-course est la contrainte UNIQUE(user_id, gift_date) posée
    // par l'INSERT ci-dessous (migration 009). Ce check seul ne suffit pas :
    // 2 requêtes concurrentes le passent toutes les deux (check-then-act).
    if (alreadyClaimedToday(lastGift, now)) {
      return NextResponse.json({ error: 'Cadeau déjà réclamé aujourd\'hui' }, { status: 400 });
    }

    const newStreak = computeStreak(lastGift, profile?.daily_gift_streak ?? 0, now);
    const gift = pickGift(newStreak);

    // CLAIM ATOMIQUE — cet INSERT doit réussir (contrainte UNIQUE sur
    // (user_id, gift_date), gift_date = DEFAULT now()::date côté DB) AVANT
    // tout octroi de récompense. Sous course concurrente, l'un des deux
    // appels reçoit une violation 23505 ici et n'a alors RIEN crédité.
    const { error: claimErr } = await supabase.schema('midas').from('daily_gifts').insert({
      user_id: user.id,
      gift_type: gift.type,
      gift_value: gift.value,
      streak_count: newStreak,
    });

    if (claimErr) {
      if (claimErr.code === '23505') {
        return NextResponse.json({ error: 'Cadeau déjà réclamé aujourd\'hui' }, { status: 400 });
      }
      console.error('[daily-gift] Erreur claim:', claimErr);
      return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
    }

    // Apply gift (claim déjà acquis, 0 risque de double-crédit à partir d'ici)
    const updates: Record<string, unknown> = {
      last_daily_gift: now.toISOString(),
      daily_gift_streak: newStreak,
    };

    if (gift.type === 'points' || gift.type === 'big_points') {
      const pts = parseInt(gift.value);
      updates.purama_points = (profile?.purama_points ?? 0) + pts;
      updates.purama_points_lifetime = (profile?.purama_points_lifetime ?? 0) + pts;

      await supabase.schema('midas').from('point_transactions').insert({
        user_id: user.id, amount: pts, type: 'earn', source: 'daily_gift',
        description: `Cadeau quotidien: ${gift.label}`,
      });
    } else if (gift.type === 'credits') {
      const extra = parseInt(gift.value);
      updates.daily_questions_limit = (profile?.daily_questions_limit ?? 5) + extra;
    } else if (gift.type === 'coupon' || gift.type === 'mega_coupon') {
      const days = gift.type === 'mega_coupon' ? 1 : gift.value === '20' ? 3 : 7;
      await supabase.schema('midas').from('user_coupons').insert({
        user_id: user.id,
        code: `DAILY-${Date.now().toString(36).toUpperCase()}`,
        discount_percent: parseInt(gift.value),
        source: 'daily',
        expires_at: new Date(now.getTime() + days * 86400000).toISOString(),
      });
    } else if (gift.type === 'ticket') {
      // Add lottery ticket
      const { data: draw } = await supabase.schema('midas').from('lottery_draws')
        .select('id').eq('status', 'upcoming').order('draw_date', { ascending: true }).limit(1).single();
      if (draw) {
        await supabase.schema('midas').from('lottery_tickets').insert({
          user_id: user.id, draw_id: draw.id, source: 'partage',
        });
      }
    }

    await supabase.schema('midas').from('profiles').update(updates).eq('id', user.id);

    return NextResponse.json({
      gift: { type: gift.type, value: gift.value, label: gift.label },
      streak: newStreak,
    });
  } catch {
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}
