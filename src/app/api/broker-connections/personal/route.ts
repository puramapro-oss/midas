import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { createReadOnlyServerClient } from '@/lib/supabase/request-client';
import { probeCapitalPersonalRead } from '@/lib/live-execution/capital-personal-read';
import { getBrokerReadiness } from '@/lib/brokers/server-readiness';

const headers = { 'Cache-Control': 'private, no-store' };

export async function GET(request: Request) {
  // A prefetch, HEAD request or cross-site navigation must not create a broker session.
  const site = request.headers.get('sec-fetch-site');
  if (request.method !== 'GET' || (site && site !== 'same-origin') || request.headers.get('X-Midas-Verify') !== 'personal') {
    return NextResponse.json({ error: 'Vérification personnelle requise' }, { status: 403, headers });
  }
  const store = await cookies();
  const client = createReadOnlyServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { cookies: { getAll: () => store.getAll() }, db: { schema: 'midas' } });
  const { data: { user }, error } = await client.auth.getUser();
  if (error || !user) return NextResponse.json({ error: 'Non authentifié' }, { status: 401, headers });
  const owner = process.env.MIDAS_PERSONAL_OWNER_ID?.trim();
  if (!owner || owner !== user.id) {
    return NextResponse.json({ error: 'Compte non associé aux identifiants personnels' }, { status: 403, headers });
  }
  try {
    const [readiness, capital] = await Promise.all([getBrokerReadiness(), probeCapitalPersonalRead(process.env)]);
    const probes = { kraken: readiness.providers.kraken, metaapi: readiness.providers.metaapi, capital };
    // Fixed projection: no balances, account identifiers, credentials or other providers.
    const providers = (['kraken', 'metaapi', 'capital'] as const).map(provider => {
      const probe = probes[provider];
      return { provider, status: probe.status, checks: probe.checks, reason: probe.reason ?? null,
        permissions: probe.permissions, observedAt: new Date().toISOString() };
    });
    return NextResponse.json({ credentialSource: 'system', providers, ordersEnabled: false }, { headers });
  } catch {
    return NextResponse.json({ error: 'Lecture personnelle non confirmée', ordersEnabled: false }, { status: 503, headers });
  }
}
