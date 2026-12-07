import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createReadOnlyServerClient } from '@/lib/supabase/request-client';
import { createServiceClient } from '@/lib/supabase/server';

const headers = { 'Cache-Control': 'private, no-store' };
const requestSchema = z.object({ provider: z.enum(['kraken', 'metaapi']),
  credentialSource: z.enum(['system', 'user']), connectionId: z.string().uuid().nullable(),
  consent: z.literal(true), confirmation: z.literal('J’autorise MIDAS à exécuter des ordres réels dans mes plafonds.') }).strict()
  .superRefine((value, context) => {
    if ((value.credentialSource === 'system' && value.connectionId !== null) ||
        (value.credentialSource === 'user' && value.connectionId === null)) {
      context.addIssue({ code: 'custom', path: ['connectionId'], message: 'Source de connexion incohérente' });
    }
  });
const revokeSchema = z.object({ provider: z.enum(['kraken', 'metaapi']) }).strict();
async function authenticated() {
  const store = await cookies();
  const client = createReadOnlyServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { cookies: { getAll: () => store.getAll() }, db: { schema: 'midas' } });
  const { data: { user }, error } = await client.auth.getUser();
  return { client, user: error ? null : user };
}
function originAllowed(request: Request) {
  const origin = request.headers.get('origin'); if (!origin) return true;
  try { const value = new URL(origin).origin; return [new URL(request.url).origin, process.env.SITE_URL, process.env.NEXT_PUBLIC_SITE_URL]
    .filter(Boolean).some(candidate => new URL(candidate!).origin === value); } catch { return false; }
}

export async function GET() {
  const { client, user } = await authenticated();
  if (!user) return NextResponse.json({ error: 'Non authentifié' }, { status: 401, headers });
  const { data, error } = await client.from('live_trading_authorizations')
    .select('id,provider,broker_connection_id,credential_source,status,consent_version,consented_at,approved_at,revoked_at,updated_at');
  return error ? NextResponse.json({ error: 'Autorisations indisponibles' }, { status: 503, headers }) :
    NextResponse.json({ authorizations: data ?? [], liveTradingEnabled: process.env.LIVE_TRADING_ENABLED === 'true',
      personalAccount: process.env.MIDAS_PERSONAL_OWNER_ID?.trim() === user.id,
      consentVersionConfigured: Boolean(process.env.MIDAS_LIVE_CONSENT_VERSION?.trim()) }, { headers });
}

export async function POST(request: Request) {
  if (!originAllowed(request)) return NextResponse.json({ error: 'Origine refusée' }, { status: 403, headers });
  const { client, user } = await authenticated();
  if (!user) return NextResponse.json({ error: 'Non authentifié' }, { status: 401, headers });
  const parsed = requestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Consentement explicite requis' }, { status: 400, headers });
  if (parsed.data.provider === 'metaapi') {
    return NextResponse.json({ error: 'MetaApi retiré du parcours opérationnel.', code: 'METAAPI_OPERATIONAL_PATH_RETIRED', state: 'unknown' }, { status: 410, headers });
  }
  const version = process.env.MIDAS_LIVE_CONSENT_VERSION?.trim();
  if (!version) return NextResponse.json({ error: 'Version du consentement indisponible' }, { status: 503, headers });
  let result: { data: unknown; error: { message?: string } | null };
  if (parsed.data.credentialSource === 'system') {
    if (process.env.MIDAS_PERSONAL_OWNER_ID?.trim() !== user.id) {
      return NextResponse.json({ error: 'Identifiants système interdits pour ce compte' }, { status: 403, headers });
    }
    result = await createServiceClient().schema('midas').rpc('request_system_live_trading_authorization', {
      p_user_id: user.id, p_provider: parsed.data.provider, p_consent_version: version,
    });
  } else {
    result = await client.rpc('request_live_trading_authorization', {
      p_provider: parsed.data.provider, p_connection_id: parsed.data.connectionId, p_consent_version: version,
    });
  }
  const { data, error } = result;
  return error || typeof data !== 'string' ? NextResponse.json({ error: 'Demande non enregistrée' }, { status: 422, headers }) :
    NextResponse.json({ id: data, status: 'pending', credentialSource: parsed.data.credentialSource,
      liveTradingEnabled: process.env.LIVE_TRADING_ENABLED === 'true' }, { status: 202, headers });
}

export async function DELETE(request: Request) {
  if (!originAllowed(request)) return NextResponse.json({ error: 'Origine refusée' }, { status: 403, headers });
  const { user } = await authenticated();
  if (!user) return NextResponse.json({ error: 'Non authentifié' }, { status: 401, headers });
  const parsed = revokeSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Fournisseur invalide' }, { status: 400, headers });
  const { data, error } = await createServiceClient().schema('midas').rpc('revoke_live_trading_authorization', {
    p_user_id: user.id, p_provider: parsed.data.provider,
  });
  return error ? NextResponse.json({ error: 'Révocation non confirmée' }, { status: 503, headers }) :
    NextResponse.json({ revoked: data === true }, { headers });
}
