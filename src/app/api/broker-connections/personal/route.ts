import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { createReadOnlyServerClient } from '@/lib/supabase/request-client';
import { getBrokerReadiness } from '@/lib/brokers/server-readiness';

const headers = { 'Cache-Control': 'private, no-store' };

export async function GET() {
  const store = await cookies();
  const client = createReadOnlyServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { cookies: { getAll: () => store.getAll() }, db: { schema: 'midas' } });
  const { data: { user }, error } = await client.auth.getUser();
  if (error || !user) return NextResponse.json({ error: 'Non authentifié' }, { status: 401, headers });
  if (process.env.MIDAS_PERSONAL_OWNER_ID?.trim() !== user.id) {
    return NextResponse.json({ error: 'Compte non associé aux identifiants personnels' }, { status: 403, headers });
  }
  try {
    const readiness = await getBrokerReadiness();
    // Fixed projection: no balances, account identifiers, credentials or other providers.
    const providers = (['kraken', 'metaapi'] as const).map(provider => {
      const probe = readiness.providers[provider];
      return { provider, status: probe.status, checks: probe.checks, reason: probe.reason ?? null,
        permissions: probe.permissions, observedAt: new Date().toISOString() };
    });
    return NextResponse.json({ credentialSource: 'system', providers, ordersEnabled: false }, { headers });
  } catch {
    return NextResponse.json({ error: 'Lecture personnelle non confirmée', ordersEnabled: false }, { status: 503, headers });
  }
}
