import { NextRequest, NextResponse } from 'next/server';
import { createReadOnlyServerClient as createServerClient } from '@/lib/supabase/request-client';
import { cookies } from 'next/headers';
import { closePaperPosition } from '@/lib/trading/paper-position';
import { validateOperationId } from '@/lib/trading/paper-validation';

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

export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const headers = { 'Cache-Control': 'private, no-store' };
  try {
    const supabase = await getAuthClient();
    const { data: { user }, error } = await supabase.auth.getUser();
    if (error || !user) return NextResponse.json({ error: 'Non authentifié' }, { status: 401, headers });
    let id: string;
    try { id = validateOperationId((await params).id); }
    catch { return NextResponse.json({ error: 'Identifiant invalide' }, { status: 400, headers }); }
    const receipt = await closePaperPosition(user.id, id);
    return NextResponse.json({ ...receipt, is_paper: true, price_basis: 'public_observation_simulation' }, { headers });
  } catch {
    return NextResponse.json({ error: 'Clôture non confirmée. Rapproche la même position avant une nouvelle tentative.',
      code: 'RECONCILIATION_REQUIRED', state: 'reconciliation_required' }, { status: 503, headers });
  }
}
