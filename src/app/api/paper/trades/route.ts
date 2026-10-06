import { NextResponse } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { z } from 'zod';
import { fetchKlinesWithSource } from '@/lib/exchange/binance-public';
import { checkRateLimit } from '@/lib/utils/rate-limiter';
import { computePaperOpen } from '@/lib/trading/paper-trading';
import type { MidasPlan } from '@/types/stripe';

const MAX_OPEN_POSITIONS = 10;

async function getAuthClient() {
  const cookieStore = await cookies();
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      // public schema (live trades table since migration 5704dc9)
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

export async function GET() {
  try {
    const supabase = await getAuthClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: 'Non authentifié' }, { status: 401 });
    }

    const { data: trades, error } = await supabase
      .from('trades')
      .select('*')
      .eq('user_id', user.id)
      .eq('is_paper_trade', true)
      .order('created_at', { ascending: false })
      .limit(100);

    if (error) {
      return NextResponse.json({ trades: [], stats: emptyStats() });
    }

    const list = trades ?? [];
    const closed = list.filter((t) => t.status === 'closed');
    const wins = closed.filter((t) => Number(t.pnl ?? 0) > 0).length;
    const losses = closed.filter((t) => Number(t.pnl ?? 0) < 0).length;
    const totalPnl = closed.reduce((s, t) => s + Number(t.pnl ?? 0), 0);
    const open = list.filter((t) => t.status === 'open').length;

    return NextResponse.json({
      trades: list,
      stats: {
        total: list.length,
        open,
        closed: closed.length,
        wins,
        losses,
        winRate: closed.length > 0 ? (wins / closed.length) * 100 : 0,
        totalPnl,
      },
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Erreur inconnue';
    return NextResponse.json({ error: msg, trades: [], stats: emptyStats() }, { status: 500 });
  }
}

function emptyStats() {
  return { total: 0, open: 0, closed: 0, wins: 0, losses: 0, winRate: 0, totalPnl: 0 };
}

const openSchema = z.object({
  pair: z.string().regex(/^[A-Z0-9]{2,15}\/[A-Z0-9]{2,10}$/, 'Format de paire invalide (ex: BTC/USDT)'),
  side: z.enum(['buy', 'sell']),
  quoteAmount: z.number().positive().max(1_000_000),
  stopLossPct: z.number().min(0.1).max(50).optional(),
  takeProfitPct: z.number().min(0.1).max(100).optional(),
});

export async function POST(request: Request) {
  try {
    const supabase = await getAuthClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: 'Non authentifié' }, { status: 401 });
    }

    const { data: profile } = await supabase
      .from('profiles')
      .select('plan')
      .eq('id', user.id)
      .single();

    const rl = await checkRateLimit(user.id, (profile?.plan as MidasPlan) ?? 'free');
    if (!rl.allowed) {
      return NextResponse.json({ error: 'Trop de requêtes, réessaie dans un instant.' }, { status: 429 });
    }

    const body = await request.json().catch(() => null);
    const parsed = openSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Données invalides', details: parsed.error.flatten() },
        { status: 400 }
      );
    }
    const { pair, side, quoteAmount, stopLossPct, takeProfitPct } = parsed.data;

    const { count: openCount } = await supabase
      .from('trades')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', user.id)
      .eq('is_paper_trade', true)
      .eq('status', 'open');

    if ((openCount ?? 0) >= MAX_OPEN_POSITIONS) {
      return NextResponse.json(
        { error: `Maximum ${MAX_OPEN_POSITIONS} positions simulées ouvertes simultanément. Clôture une position avant d'en ouvrir une nouvelle.` },
        { status: 400 }
      );
    }

    const { candles } = await fetchKlinesWithSource(pair, '1m', 1);
    const lastCandle = candles[candles.length - 1];
    if (!lastCandle || !Number.isFinite(lastCandle.close) || lastCandle.close <= 0) {
      return NextResponse.json(
        { error: 'Prix de marché indisponible pour cette paire pour le moment. Réessaie dans un instant.' },
        { status: 503 }
      );
    }

    const entryPrice = lastCandle.close;
    const { quantity, stopLoss, takeProfit } = computePaperOpen({
      side,
      entryPrice,
      quoteAmount,
      stopLossPct,
      takeProfitPct,
    });

    const { data: trade, error: insertError } = await supabase
      .from('trades')
      .insert({
        user_id: user.id,
        pair,
        side,
        type: 'market',
        strategy: 'manual',
        is_paper_trade: true,
        entry_price: entryPrice,
        current_price: entryPrice,
        quantity,
        quote_amount: quoteAmount,
        stop_loss: stopLoss,
        take_profit: takeProfit,
        status: 'open',
      })
      .select('*')
      .single();

    if (insertError) {
      return NextResponse.json({ error: `Erreur d'ouverture: ${insertError.message}` }, { status: 500 });
    }

    return NextResponse.json({ trade }, { status: 201 });
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Erreur interne';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
