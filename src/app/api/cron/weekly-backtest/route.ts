import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { assertCronAuth } from '@/lib/cron-auth';
import { RECORDED_CACHE } from '@/lib/trading/recorded-performance';

// Existing scheduled job is an inventory, not a strategy execution or performance proof.
export async function GET(request: NextRequest) {
  const unauthorized = assertCronAuth(request);
  if (unauthorized) return unauthorized;
  try {
    const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { db: { schema: 'public' } });
    const now = new Date().toISOString(), start = new Date(Date.parse(now) - 7 * 86400000).toISOString();
    const { data, error, count } = await supabase.from('signals').select('id, pair, created_at', { count: 'exact' })
      .gte('created_at', start).lt('created_at', now).eq('is_active', false).order('created_at', { ascending: false }).order('id', { ascending: true })
      .limit(100).abortSignal(AbortSignal.timeout(15000));
    if (error || !Array.isArray(data) || count === null || !Number.isSafeInteger(count) || count < data.length || data.length !== Math.min(100, count)) throw new Error('inventory_unavailable');
    const report = { status: 'inventory_only', backtest_executed: false, performance_available: false,
      period_start: start, period_end: now, total_signals: count, sampled_signals: data.length,
      truncated: count > data.length, sample_pairs: [...new Set(data.map(row => row.pair))] };
    const { error: storageError } = await supabase.from('market_cache').upsert({ key: 'weekly_backtest', type: 'backtest_report', data: report,
      expires_at: new Date(Date.parse(now) + 7 * 86400000).toISOString(), updated_at: now }, { onConflict: 'key' });
    if (storageError) throw new Error('inventory_storage_failed');
    return NextResponse.json(report, { headers: RECORDED_CACHE });
  } catch { return NextResponse.json({ code: 'INVENTORY_UNAVAILABLE', error: 'Inventaire indisponible. Aucun backtest exécuté.' }, { status: 503, headers: RECORDED_CACHE }); }
}
