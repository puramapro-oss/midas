import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { createReadOnlyServerClient as createServerClient } from '@/lib/supabase/request-client';
import Stripe from 'stripe';

const headers = { 'Cache-Control': 'private, no-store' };

function getStripe() {
  return new Stripe(process.env.STRIPE_SECRET_KEY!, { typescript: true });
}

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
  const { data: { user }, error } = await supabase.auth.getUser();
  return { user: error ? null : user, supabase };
}

export async function POST() {
  try {
    const { user, supabase } = await getAuthUser();
    if (!user) {
      return NextResponse.json({ error: 'Non autorise' }, { status: 401, headers });
    }

    // D-MI03 (2026-09-03) : l'ancienne branche ?action=cancel écrivait sur
    // `subscriptions`, une table qui n'existe pas en base (vérifié en direct sur
    // le VPS, `to_regclass('public.subscriptions')` NULL) — dead code silencieux.
    // La résiliation réelle passe maintenant par /api/stripe/retention/cancel
    // (échelle anti-résiliation complète, RetentionLadder). Cette route reste le
    // portail Stripe pur (gestion moyen de paiement).

    // Portail de gestion abo
    const { data: profile, error } = await supabase
      .from('profiles')
      .select('stripe_customer_id')
      .eq('id', user.id)
      .single();

    if (error) return NextResponse.json({ error: 'Portail de facturation indisponible.' }, { status: 503, headers });

    if (!profile?.stripe_customer_id) {
      return NextResponse.json({ error: 'Aucun abonnement Stripe actif' }, { status: 400, headers });
    }

    const session = await getStripe().billingPortal.sessions.create({
      customer: profile.stripe_customer_id,
      return_url: `${process.env.NEXT_PUBLIC_SITE_URL}/dashboard`, // D2=A : /dashboard/settings/abonnement neutralisé — retour sur le dashboard
    });

    return NextResponse.json({ url: session.url }, { headers });
  } catch {
    return NextResponse.json({ error: 'Portail de facturation indisponible.' }, { status: 503, headers });
  }
}
