import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { createReadOnlyServerClient } from '@/lib/supabase/request-client';
import { frequencyRequestSchema, prepareFrequencyPolicy } from '@/lib/live-execution/frequency-policy';
import { providerRiskCeilings } from '@/lib/live-execution/risk-settings';

const headers = { 'Cache-Control': 'private, no-store' };
/** Authenticated preparation. No writes, provider calls, consent or worker activation. */
export async function POST(request: Request) {
  const store = await cookies();
  const client = createReadOnlyServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { cookies: { getAll: () => store.getAll() }, db: { schema: 'midas' } });
  const { data: { user }, error: authError } = await client.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Non authentifié' }, { status: 401, headers });
  const parsed = frequencyRequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Fréquence invalide' }, { status: 400, headers });
  const ceiling = providerRiskCeilings(parsed.data.provider);
  const { data, error } = await client.from('user_risk_settings').select('max_open_positions,version')
    .eq('user_id', user.id).eq('provider', parsed.data.provider).maybeSingle();
  if (!ceiling.configured || error || !data || !Number.isSafeInteger(Number(data.max_open_positions)) || Number(data.max_open_positions) < 1) {
    return NextResponse.json({ error: 'Limites du compte indisponibles' }, { status: 503, headers });
  }
  return NextResponse.json({ ...prepareFrequencyPolicy(parsed.data, ceiling.ceilings.maxOpenPositions, Number(data.max_open_positions)),
    riskSettingsVersion: data.version, persistence: 'none',
    message: 'Préparation uniquement. Aucun réglage enregistré et aucune exécution activée.' }, { headers });
}
