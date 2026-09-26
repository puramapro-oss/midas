import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { createServerClient } from '@supabase/ssr';
import { z } from 'zod';
import { PLAN_LIMITS } from '@/lib/utils/constants';
import type { MidasPlan } from '@/types/stripe';
import { executeTrade } from '@/lib/trading/trade-executor';
import { claimDailyTradeUse, enforceMaxPositions } from '@/lib/trading/trade-quota';
import type { CoordinatorDecision } from '@/lib/agents/types';

const bodySchema = z.object({
  pair: z.string().min(1).max(30),
  side: z.enum(['buy', 'sell']),
  strategy: z.string().min(1).max(50),
  entryPrice: z.number().positive(),
  positionSizePct: z.number().positive().max(100),
  quoteAmount: z.number().positive().max(1000000).optional(),
  stopLoss: z.number().positive().optional(),
  takeProfit: z.number().positive().optional(),
  isPaperTrade: z.boolean().default(false),
  botId: z.string().uuid().optional(),
  exchangeConnectionId: z.string().uuid(),
});

async function getAuthUser() {
  const cookieStore = await cookies();
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() { return cookieStore.getAll(); },
        setAll() {},
      },
    }
  );
  const { data: { user } } = await supabase.auth.getUser();
  return { user, supabase };
}

export async function POST(request: Request) {
  try {
    const { user, supabase } = await getAuthUser();
    if (!user) {
      return NextResponse.json({ error: 'Non autorise' }, { status: 401 });
    }

    const body = await request.json();
    const parsed = bodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Donnees invalides', details: parsed.error.flatten() }, { status: 400 });
    }

    const { pair, side, strategy, entryPrice, positionSizePct, quoteAmount, stopLoss, takeProfit, isPaperTrade, exchangeConnectionId } = parsed.data;

    // Décision Tissma D2=A (2026-09-05) : MIDAS reste un outil
    // d'information/éducation. Une demande d'ordre réel est refusée avant
    // toute lecture de clé exchange ou construction de décision actionnable.
    if (!isPaperTrade) {
      return NextResponse.json(
        { error: 'MIDAS autorise uniquement les simulations éducatives.' },
        { status: 403 },
      );
    }

    // Fetch profile
    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('id, plan, role, daily_trades_used, daily_questions_reset_at, paper_trading_until')
      .eq('id', user.id)
      .single();

    if (profileError || !profile) {
      return NextResponse.json({ error: 'Profil introuvable' }, { status: 404 });
    }

    // Note D2=A : tout !isPaperTrade est déjà refusé 403 plus haut ; le
    // bloc historique « paper trading obligatoire 7 jours » est devenu
    // inatteignable et a été retiré.

    // Check trade limits (super_admin bypass)
    // R4 : ancien check-then-act (lecture unique + increment calcule cote client en fin de
    // route) permettait a N requetes concurrentes de toutes lire le meme compteur, de
    // toutes passer le check, et de n'ecrire (dernier gagnant) qu'1 seul increment au lieu
    // de N — la limite quotidienne du plan etait contournable par pur parallelisme. Le
    // claim CAS ci-dessous reserve le trade AVANT meme de l'executer (cf trade-quota.ts).
    if (profile.role !== 'super_admin') {
      const plan = (profile.plan as MidasPlan) ?? 'free';
      const limit = PLAN_LIMITS[plan]?.limits.daily_trades ?? 5;

      const claim = await claimDailyTradeUse(supabase, { userId: user.id, limit });
      if (claim.statut === 'limite_atteinte') {
        return NextResponse.json(
          { error: 'Limite de trades quotidiens atteinte', limit, used: claim.used },
          { status: 429 }
        );
      }
      if (claim.statut === 'erreur') {
        return NextResponse.json({ error: 'Erreur interne' }, { status: 500 });
      }
    }

    // Verify exchange connection belongs to user
    const { data: exchangeConn, error: exchangeError } = await supabase
      .from('exchange_connections')
      .select('id, exchange, is_active')
      .eq('id', exchangeConnectionId)
      .eq('user_id', user.id)
      .single();

    if (exchangeError || !exchangeConn) {
      return NextResponse.json({ error: 'Connexion exchange introuvable' }, { status: 404 });
    }

    if (!exchangeConn.is_active) {
      return NextResponse.json({ error: 'Connexion exchange inactive' }, { status: 400 });
    }

    // Check max positions (fail-fast, cas nominal — l'unicite reelle est appliquee APRES
    // executeTrade via enforceMaxPositions, cf commentaire plus bas et trade-quota.ts)
    const plan = (profile.plan as MidasPlan) ?? 'free';
    const maxPositions = PLAN_LIMITS[plan]?.limits.max_positions ?? 3;

    const { count: openPositions } = await supabase
      .from('trades')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', user.id)
      .eq('status', 'open');

    if ((openPositions ?? 0) >= maxPositions) {
      return NextResponse.json(
        { error: 'Nombre maximum de positions atteint', max: maxPositions },
        { status: 429 }
      );
    }

    // Build coordinator decision for the trade executor
    const decision: CoordinatorDecision = {
      action: side as 'buy' | 'sell',
      pair,
      entry_price: entryPrice,
      stop_loss: stopLoss ?? 0,
      take_profit: takeProfit ?? 0,
      confidence: 0.8,
      composite_score: 75,
      position_size_pct: positionSizePct,
      strategy,
      reasoning: `Manual ${side} ${pair} via dashboard`,
      agent_results: [],
      risk_reward_ratio: takeProfit && stopLoss && entryPrice !== stopLoss
        ? Math.abs((takeProfit - entryPrice) / (entryPrice - stopLoss))
        : 0,
      // Honnête : décision manuelle, pas validée par le Shield coordinateur.
      // Le gate réel est exécuté par simulate() côté exécuteur.
      approved_by_shield: false,
    };

    // Execute trade (paper only, D2=A) through the full Shield pipeline
    const result = await executeTrade(decision, user.id, { quoteAmount });

    if (!result.success) {
      return NextResponse.json(
        { error: result.error ?? 'Erreur execution trade' },
        { status: 400 }
      );
    }

    // R4 : le check pre-insert ci-dessus lit un compte qui peut deja etre perime au moment
    // ou CE trade est reellement insere (course concurrente) — recomptage post-insert
    // autoritaire, annule CETTE position si la limite a ete depassee entre-temps.
    if (result.trade_id) {
      const enforcement = await enforceMaxPositions(supabase, {
        userId: user.id,
        tradeId: result.trade_id,
        maxPositions,
      });
      if (!enforcement.kept) {
        return NextResponse.json(
          { error: 'Nombre maximum de positions atteint (course concurrente detectee)', max: maxPositions },
          { status: 429 }
        );
      }
    }

    return NextResponse.json({
      trade: {
        id: result.trade_id,
        order_id: result.order_id,
        executed_price: result.executed_price,
        executed_quantity: result.executed_quantity,
        fees: result.fees,
        slippage_pct: result.slippage_pct,
        is_paper: result.is_paper,
      },
    }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Erreur interne';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
