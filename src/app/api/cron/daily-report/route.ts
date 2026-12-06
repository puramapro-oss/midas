import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { assertCronAuth } from '@/lib/cron-auth';

export async function GET(request: NextRequest) {
  const unauthorized = assertCronAuth(request);
  if (unauthorized) return unauthorized;

  try {
    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
      { db: { schema: 'public' } }
    );

    const todayStart = new Date();
    todayStart.setUTCHours(0, 0, 0, 0);
    const todayEnd = new Date();
    todayEnd.setUTCHours(23, 59, 59, 999);

    const { data: profiles, error: profilesError } = await supabase
      .from('profiles')
      .select('id')
      .gt('login_count', 0);

    if (profilesError) {
      return NextResponse.json({ error: 'Erreur récupération profils' }, {
        status: 500,
        headers: { 'Cache-Control': 'no-store' },
      });
    }

    if (!profiles || profiles.length === 0) {
      return NextResponse.json({ success: true, processed: 0, failed: 0 }, {
        headers: { 'Cache-Control': 'no-store' },
      });
    }

    let processed = 0;
    let failed = 0;

    for (const profile of profiles) {
      const { data: trades } = await supabase
        .from('trades')
        .select('pnl, status, side, pair')
        .eq('user_id', profile.id)
        .gte('created_at', todayStart.toISOString())
        .lte('created_at', todayEnd.toISOString());

      const closedTrades = trades?.filter((t) => t.status === 'closed') ?? [];
      const totalPnl = closedTrades.reduce((sum, t) => sum + (t.pnl ?? 0), 0);
      const winningTrades = closedTrades.filter((t) => (t.pnl ?? 0) > 0).length;
      const losingTrades = closedTrades.filter((t) => (t.pnl ?? 0) < 0).length;
      if ((trades?.length ?? 0) === 0) continue;

      const bestTradePnl = closedTrades.length > 0
        ? Math.max(...closedTrades.map((t) => t.pnl ?? 0))
        : null;
      const worstTradePnl = closedTrades.length > 0
        ? Math.min(...closedTrades.map((t) => t.pnl ?? 0))
        : null;
      // pnl_pct stays null until a measured opening balance exists. An average
      // trade pnl is not a return. Columns are those of 001_initial_schema.sql.
      const { error: insertError } = await supabase
        .from('daily_performance')
        .upsert(
          {
            user_id: profile.id,
            date: todayStart.toISOString().split('T')[0],
            trades_count: trades?.length ?? 0,
            winning_trades: winningTrades,
            losing_trades: losingTrades,
            pnl: Math.round(totalPnl * 100) / 100,
            pnl_pct: null,
            best_trade_pnl: bestTradePnl,
            worst_trade_pnl: worstTradePnl,
          },
          { onConflict: 'user_id,date' }
        );

      if (!insertError) {
        processed++;
      } else {
        failed++;
        console.error('[cron/daily-report] upsert daily_performance échoué');
      }
    }

    return NextResponse.json({
      success: failed === 0,
      processed,
      failed,
      date: todayStart.toISOString().split('T')[0],
      timestamp: new Date().toISOString(),
    }, {
      status: failed === 0 ? 200 : 503,
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch {
    return NextResponse.json({ error: 'Rapport journalier indisponible' }, {
      status: 500,
      headers: { 'Cache-Control': 'no-store' },
    });
  }
}
