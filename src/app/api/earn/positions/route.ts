import { NextRequest, NextResponse } from 'next/server';
import { createReadOnlyServerClient as createServerClient } from '@/lib/supabase/request-client';
import { cookies } from 'next/headers';

async function getAuthClient() {
  const cookieStore = await cookies();
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      db: { schema: 'midas' },
      cookies: {
        getAll() { return cookieStore.getAll(); },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options)
            );
          } catch { /* Server Component — safe to ignore */ }
        },
      },
    }
  );
}

// GET — user's earn positions + history
export async function GET(request: NextRequest) {
  try {
    const supabase = await getAuthClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Non authentifié' }, { status: 401 });

    const tab = request.nextUrl.searchParams.get('tab') ?? 'positions';

    if (tab === 'positions') {
      const { data: positions } = await supabase
        .from('earn_positions')
        .select('*')
        .eq('user_id', user.id)
        .eq('status', 'active')
        .order('created_at', { ascending: false });

      const active = positions ?? [];
      const totalInvested = active.reduce((s, p) => s + Number(p.amount), 0);
      const totalEarnings = active.reduce((s, p) => s + Number(p.total_earnings), 0);
      const dailyEarnings = active.reduce((s, p) => s + Number(p.daily_earnings), 0);
      const avgApy = active.length > 0
        ? active.reduce((s, p) => s + Number(p.apy), 0) / active.length
        : 0;

      return NextResponse.json({
        positions: active,
        stats: { totalInvested, totalEarnings, dailyEarnings, avgApy, count: active.length },
      });
    }

    if (tab === 'history') {
      const { data: history } = await supabase
        .from('earn_history')
        .select('*')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
        .limit(100);

      return NextResponse.json({ history: history ?? [] });
    }

    return NextResponse.json({ error: 'Tab invalide' }, { status: 400 });
  } catch {
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}

// Historical Binance Earn rows remain readable, but mutations are deliberately
// disabled: MIDAS cannot claim a provider placement or redemption without a
// complete provider receipt and reconciliation.
export async function POST(_request: NextRequest) {
  try {
    const supabase = await getAuthClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Non authentifié' }, { status: 401 });
    return NextResponse.json({
      error: 'Binance Earn est désactivé. Les positions historiques sont en lecture seule.',
      state: 'unavailable',
    }, { status: 410 });
  } catch {
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}
