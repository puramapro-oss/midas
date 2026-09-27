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
      return NextResponse.json({ error: 'Erreur récupération profils', details: profilesError.message }, { status: 500 });
    }

    if (!profiles || profiles.length === 0) {
      return NextResponse.json({ success: true, processed: 0 });
    }

    let processed = 0;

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
      const pnlPct = closedTrades.length > 0
        ? Math.round((totalPnl / closedTrades.length) * 100) / 100
        : 0;

      // Colonnes réelles de public.daily_performance (supabase/migrations/001_initial_schema.sql
      // + src/app/api/setup/route.ts) : pnl, pnl_pct, trades_count, winning_trades, losing_trades,
      // best_trade_pnl, worst_trade_pnl, max_drawdown — PAS total_trades/closed_trades/total_pnl/
      // win_rate/updated_at (colonnes inexistantes, upsert échouait silencieusement à chaque run,
      // daily_performance restait vide en permanence — cf LOCKS.md CONFIRMÉ:R5-midas-daily-performance-schema-mismatch).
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
            pnl_pct: pnlPct,
            best_trade_pnl: bestTradePnl,
            worst_trade_pnl: worstTradePnl,
          },
          { onConflict: 'user_id,date' }
        );

      if (!insertError) {
        processed++;
      } else {
        console.error('[cron/daily-report] upsert daily_performance échoué', {
          user_id: profile.id,
          message: insertError.message,
        });
      }
    }

    return NextResponse.json({
      success: true,
      processed,
      date: todayStart.toISOString().split('T')[0],
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Erreur interne';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
