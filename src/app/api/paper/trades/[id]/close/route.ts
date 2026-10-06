import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { fetchKlinesWithSource } from '@/lib/exchange/binance-public';
import { computePaperClose } from '@/lib/trading/paper-trading';

async function getAuthClient() {
  const cookieStore = await cookies();
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() { return cookieStore.getAll(); },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options)
            );
          } catch { /* Server Component */ }
        },
      },
    }
  );
}

export async function POST(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const supabase = await getAuthClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: 'Non authentifié' }, { status: 401 });
    }

    const { data: trade, error: fetchError } = await supabase
      .from('trades')
      .select('*')
      .eq('id', id)
      .eq('user_id', user.id)
      .eq('is_paper_trade', true)
      .single();

    if (fetchError || !trade) {
      return NextResponse.json({ error: 'Position simulée introuvable' }, { status: 404 });
    }

    if (trade.status !== 'open') {
      return NextResponse.json({ error: 'Cette position est déjà clôturée' }, { status: 400 });
    }

    const { candles } = await fetchKlinesWithSource(trade.pair, '1m', 1);
    const lastCandle = candles[candles.length - 1];
    if (!lastCandle || !Number.isFinite(lastCandle.close) || lastCandle.close <= 0) {
      return NextResponse.json(
        { error: 'Prix de marché indisponible pour clôturer cette position. Réessaie dans un instant.' },
        { status: 503 }
      );
    }

    const exitPrice = lastCandle.close;
    const entryPrice = Number(trade.entry_price ?? 0);
    const quantity = Number(trade.quantity ?? 0);
    const quoteAmount = Number(trade.quote_amount ?? 0);

    const { pnl, pnlPct, fees } = computePaperClose({
      side: trade.side as 'buy' | 'sell',
      entryPrice,
      exitPrice,
      quantity,
      quoteAmount,
    });

    const { data: updated, error: updateError } = await supabase
      .from('trades')
      .update({
        exit_price: exitPrice,
        current_price: exitPrice,
        pnl,
        pnl_pct: pnlPct,
        fees,
        status: 'closed',
        close_reason: 'manual',
        closed_at: new Date().toISOString(),
      })
      .eq('id', id)
      .eq('user_id', user.id)
      .select('*')
      .single();

    if (updateError) {
      return NextResponse.json({ error: `Erreur de clôture: ${updateError.message}` }, { status: 500 });
    }

    return NextResponse.json({ trade: updated });
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Erreur interne';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
