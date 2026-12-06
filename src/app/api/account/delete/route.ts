/**
 * POST /api/account/delete   — programme la suppression du compte dans 30 jours (RGPD art. 17).
 * DELETE /api/account/delete — annule une demande de suppression en cours (période de grâce).
 *
 * Pattern identique à `arogya/src/app/api/account/delete/route.ts` (implémentation réelle
 * déjà en production dans l'écosystème Purama, réutilisée telle quelle).
 *
 * Pas de `checkRateLimit` ici : la signature MIDAS (`checkRateLimit(userId, plan)`, quota
 * par plan d'abonnement) ne correspond pas au rate-limit par clé libre attendu par ce bloc
 * — non bloquant pour la conformité RGPD (protection anti-abus additionnelle uniquement,
 * cf packages/legal/README.md).
 */
import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { getLegalServiceClient } from '@/lib/legal/db';

const GRACE_PERIOD_DAYS = 30;

const requestSchema = z.object({
  reason: z.string().max(500).optional(),
  confirm: z.literal('DELETE_MY_ACCOUNT'),
});

export async function POST(req: NextRequest) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();
    if (authError || !user) return NextResponse.json({ error: 'Connexion requise.' }, { status: 401 });

    const json = await req.json().catch(() => null);
    const parsed = requestSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ error: "Confirmation invalide. Tape 'DELETE_MY_ACCOUNT' pour confirmer." }, { status: 400 });
    }

    const legalDb = getLegalServiceClient();
    // Row-level conflict handling must be atomic with the cron's claim.
    const { data: scheduledFor, error } = await legalDb.rpc('schedule_account_deletion', {
      p_user_id: user.id, p_reason: parsed.data.reason ?? null,
    });

    if (error) {
      return NextResponse.json({ error: 'Demande impossible. Reessaie ou contacte le support.' }, { status: 500 });
    }

    if (scheduledFor === null) return NextResponse.json({ error: 'Suppression déjà prise en charge. Contacte le support.' }, { status: 409 });
    if (typeof scheduledFor !== 'string' || !Number.isFinite(Date.parse(scheduledFor))) {
      return NextResponse.json({ error: 'Planification non confirmée.' }, { status: 503 });
    }
    return NextResponse.json({ ok: true, scheduled_for: scheduledFor, grace_period_days: GRACE_PERIOD_DAYS });
  } catch {
    return NextResponse.json({ error: 'Demande impossible. Reessaie ou contacte le support.' }, { status: 500 });
  }
}

export async function DELETE(_req: NextRequest) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();
    if (authError || !user) return NextResponse.json({ error: 'Connexion requise.' }, { status: 401 });

    const legalDb = getLegalServiceClient();
    const { data, error } = await legalDb
      .from('account_deletion_requests')
      .update({ status: 'cancelled', cancelled_at: new Date().toISOString() })
      .eq('user_id', user.id)
      .eq('status', 'scheduled').select('id').maybeSingle();

    if (error) {
      return NextResponse.json({ error: 'Annulation impossible. Reessaie ou contacte le support.' }, { status: 500 });
    }
    if (!data) return NextResponse.json({ error: 'Aucune demande en attente annulable. Vérifie son état ou contacte le support.' }, { status: 409 });
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: 'Annulation impossible. Reessaie ou contacte le support.' }, { status: 500 });
  }
}
