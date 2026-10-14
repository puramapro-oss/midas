import { readPaperTrades, recordedError, RECORDED_CACHE } from '@/lib/trading/recorded-performance';
import { paperHistoryResponse, recordedPagination } from '@/lib/trading/recorded-report';
import { NextResponse } from 'next/server';
import { createReadOnlyServerClient as createServerClient } from '@/lib/supabase/request-client';
import { cookies } from 'next/headers';
import { z } from 'zod';
import { checkRateLimit } from '@/lib/utils/rate-limiter';
import { executeManualPaperTrade } from '@/lib/trading/paper-manual';
import { paperFailure, parsePaperReceipt } from '@/lib/trading/paper-outcome';
import type { MidasPlan } from '@/types/stripe';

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

export async function GET(request: Request) {
  try {
    const supabase = await getAuthClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return NextResponse.json({ code: 'UNAUTHENTICATED', error: 'Non authentifié' }, { status: 401, headers: RECORDED_CACHE });
    const page = recordedPagination(new URL(request.url).searchParams);
    const asOf = Date.now();
    const trades = await readPaperTrades(supabase, user.id, asOf);
    return NextResponse.json(paperHistoryResponse(trades, asOf, page), { headers: RECORDED_CACHE });
  } catch (error) {
    const failure = recordedError(error);
    return NextResponse.json(failure.body, { status: failure.status, headers: RECORDED_CACHE });
  }
}

const openSchema = z.object({
  operation_id: z.string().uuid().transform(value => value.toLowerCase()),
  pair: z.string().regex(/^[A-Z0-9]{2,15}\/USDT$/).refine(pair => pair !== 'USDT/USDT'),
  side: z.enum(['buy', 'sell']),
  quoteAmount: z.number().positive().max(1_000_000),
  stopLossPct: z.number().min(0.1).max(15),
  takeProfitPct: z.number().positive().max(100),
}).strict().refine(input => input.takeProfitPct / input.stopLossPct >= 1.5);

export async function POST(request: Request) {
  let operationId: string | null = null;
  const respond = (body: unknown, status: number) => NextResponse.json(body, { status, headers: RECORDED_CACHE });
  try {
    const supabase = await getAuthClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return respond({ error: 'Non authentifié' }, 401);
    const parsed = openSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return respond({ error: 'Données invalides : UUID, montant, stop et objectif explicites requis.' }, 400);
    operationId = parsed.data.operation_id;
    const { data: profile, error: profileError } = await supabase.from('profiles').select('plan').eq('id', user.id).single();
    if (profileError || !profile) return respond(paperFailure('Profil indisponible. Conserve cet identifiant pour vérifier.', operationId, true), 503);
    const rl = await checkRateLimit(user.id, (profile.plan as MidasPlan) ?? 'free');
    if (!rl.allowed) return respond(paperFailure('Trop de requêtes, réessaie avec le même identifiant.', operationId, true), 429);
    // The existing durable engine alone owns admission, quotas and insertion.
    const result = await executeManualPaperTrade(parsed.data, user.id);
    if (!result || result.operation_id !== operationId || (result.success !== true &&
        (result.success !== false || !['not_executed', 'reconciliation_required'].includes(result.state) ||
         result.audit_status !== (result.state === 'not_executed' ? 'not_recorded' : 'unknown')))) throw new Error('Invalid execution outcome');
    if (!result.success) return respond(paperFailure(
      result.state === 'reconciliation_required' ? 'Ouverture non confirmée. Conserve cet identifiant pour vérifier.' : 'Position non ouverte. Vérifie les paramètres et la disponibilité du marché.',
      operationId, result.state === 'reconciliation_required'), result.state === 'reconciliation_required' ? 503 : 409);
    return respond(parsePaperReceipt(result, operationId), result.replayed ? 200 : 201);
  } catch {
    return respond(paperFailure('Ouverture non confirmée. Réessaie avec le même identifiant.', operationId, true), 503);
  }
}
