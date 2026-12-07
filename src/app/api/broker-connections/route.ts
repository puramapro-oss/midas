import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { z } from 'zod';
import { createReadOnlyServerClient as createServerClient } from '@/lib/supabase/request-client';
import { createServiceClient } from '@/lib/supabase/server';
import { encrypt } from '@/lib/exchange/encryption';
import { encryptedBrokerFields, validateBrokerConnection } from '@/lib/brokers/connection-validation';
import { validateKrakenLivePermissions } from '@/lib/brokers/live-connection-validation';
import { brokerConnectionFailure } from '@/lib/brokers/connection-failure';

const CACHE_HEADERS = { 'Cache-Control': 'no-store, max-age=0' };
const revokeSchema = z.object({ id: z.string().uuid() }).strict();

async function authenticatedClient() {
  const cookieStore = await cookies();
  const client = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { cookies: { getAll: () => cookieStore.getAll() }, db: { schema: 'midas' } },
  );
  const { data: { user }, error } = await client.auth.getUser();
  return { client, user: error ? null : user };
}

const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: CACHE_HEADERS });

export async function GET() {
  const { client, user } = await authenticatedClient();
  if (!user) return reply({ error: 'Non authentifié' }, 401);
  const { data, error } = await client.from('broker_connections')
    .select('id,provider,environment,platform,label,validation_state,permissions,last_validated_at,created_at')
    .order('created_at', { ascending: false });
  if (error) return reply({ error: 'Connexions indisponibles', state: 'unknown' }, 503);
  return reply({ connections: data ?? [], ordersEnabled: process.env.LIVE_TRADING_ENABLED === 'true' });
}

export async function POST(request: Request) {
  const { client, user } = await authenticatedClient();
  if (!user) return reply({ error: 'Non authentifié' }, 401);
  const body = await request.json().catch(() => null);
  const provider = body && typeof body === 'object' && 'provider' in body &&
    (body.provider === 'kraken' || body.provider === 'metaapi') ? body.provider : null;
  if (provider === 'metaapi') return reply({ error: 'MetaApi retiré du parcours opérationnel.', code: 'METAAPI_OPERATIONAL_PATH_RETIRED', state: 'unknown' }, 410);
  try {
    const requestLive = body && typeof body === 'object' && 'requestLive' in body && body.requestLive === true;
    const validationBody = body && typeof body === 'object' ? { ...body } as Record<string, unknown> : body;
    if (validationBody && typeof validationBody === 'object') delete validationBody.requestLive;
    const { input, verified } = await validateBrokerConnection(validationBody);
    const fields = encryptedBrokerFields(input);
    const identifier = encrypt(fields.identifier);
    const secret = encrypt(fields.secret);
    if (requestLive && input.provider !== 'kraken') return reply({ error: 'Permission de trading MetaApi non attestable sans recette fournisseur.', state: 'unknown' }, 422);
    if (requestLive && input.provider === 'kraken') await validateKrakenLivePermissions(input);
    const target = requestLive ? createServiceClient().schema('midas') : client;
    const { data, error } = await target.rpc(requestLive ? 'store_live_broker_connection' : 'store_broker_connection', {
      ...(requestLive ? { p_user_id: user.id } : {}),
      p_provider: verified.provider,
      p_environment: verified.environment,
      p_platform: verified.platform,
      p_label: input.label,
      p_region: verified.region,
      p_identifier_encrypted: identifier.encrypted,
      p_identifier_iv: identifier.iv,
      p_secret_encrypted: secret.encrypted,
      p_secret_iv: secret.iv,
    });
    if (error || typeof data !== 'string') return reply({ error: 'Enregistrement non confirmé', state: 'unknown' }, 503);
    return reply({ connection: { id: data, ...verified, label: input.label,
      permissions: requestLive ? ['read', 'trade'] : verified.permissions,
      validationState: requestLive ? 'verified_live' : 'verified_read_only' }, providerRevocationRequired: false }, 201);
  } catch (error) {
    const failure = brokerConnectionFailure(error);
    if (provider) {
      await client.rpc('record_broker_connection_failure', { p_provider: provider, p_outcome: 'not_verified' });
    }
    return reply({ error: failure.message, code: failure.code, state: 'unknown' }, failure.status);
  }
}

export async function DELETE(request: Request) {
  const { client, user } = await authenticatedClient();
  if (!user) return reply({ error: 'Non authentifié' }, 401);
  const parsed = revokeSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return reply({ error: 'Identifiant invalide' }, 400);
  const { data, error } = await client.rpc('revoke_broker_connection', { p_id: parsed.data.id });
  if (error) return reply({ error: 'Révocation non confirmée', state: 'unknown' }, 503);
  if (data !== true) return reply({ error: 'Connexion introuvable' }, 404);
  return reply({ revoked: true, providerRevocationRequired: true,
    message: 'Identifiants supprimés de MIDAS. Révoque aussi la clé ou le token chez le fournisseur.' });
}
