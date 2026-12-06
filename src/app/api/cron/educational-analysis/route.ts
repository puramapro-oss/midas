import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { coordinate } from '@/lib/ai/coordinator';
import { fetchKlines } from '@/lib/exchange/kraken-public';
import { assertCronAuth } from '@/lib/cron-auth';
import { analysisReceipt } from '@/lib/ai/analysis-receipt';

export const maxDuration = 120;
const PAIRS = ['BTC/USDT', 'ETH/USDT', 'SOL/USDT'];

/** Periodic six-agent observation. The coordinator enforces D2=A and can only return hold. */
export async function GET(request: NextRequest) {
  const unauthorized = assertCronAuth(request);
  if (unauthorized) return unauthorized;
  const supabase = createClient(process.env.SUPABASE_URL?.trim() || process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { db: { schema: 'midas' } });
  const decisions: Array<{ pair: string; action: 'hold'; score: number } & ReturnType<typeof analysisReceipt>> = [];
  let failures = 0;
  for (const pair of PAIRS) {
    try {
      const candles = await fetchKlines(pair, '1h', 200);
      if (candles.length < 200) { failures++; continue; }
      const decision = await coordinate({ pair, candles, account_balance: 10_000, current_drawdown_pct: 0,
        open_positions: 0, daily_trades_count: 0 });
      if (decision.action !== 'hold' || decision.entry_price !== 0 || decision.position_size_pct !== 0) {
        failures++; continue;
      }
      const evidence = analysisReceipt(decision);
      const { error } = await supabase.from('ai_memory').insert({ pattern_type: 'educational_analysis',
        strategy: decision.strategy, pair, predicted_confidence: decision.confidence, market_regime: 'unknown',
        indicators_snapshot: { score: decision.composite_score, action: 'hold', evidence }, lesson: decision.reasoning.slice(0, 500) });
      if (error) { failures++; continue; }
      decisions.push({ pair, action: 'hold', score: decision.composite_score, ...evidence });
    } catch { failures++; }
  }
  const ok = failures === 0 && decisions.length === PAIRS.length;
  return NextResponse.json({ ok, mode: 'education_only', decisions, failures, timestamp: new Date().toISOString() },
    { status: ok ? 200 : 503, headers: { 'Cache-Control': 'private, no-store' } });
}
