import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { createReadOnlyServerClient } from '@/lib/supabase/request-client';

const CACHE_HEADERS = { 'Cache-Control': 'private, no-store' };
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: CACHE_HEADERS });

export async function GET() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !supabaseAnonKey) {
    return reply({ status: 'unavailable', liveTradingEnabled: false, error: 'Authentification indisponible' }, 503);
  }
  const cookieStore = await cookies();
  const client = createReadOnlyServerClient(supabaseUrl, supabaseAnonKey, { cookies: { getAll: () => cookieStore.getAll() } });
  const { data: { user }, error: userError } = await client.auth.getUser();
  if (userError || !user) return reply({ error: 'Non autorisé' }, 401);
  const { data: profile, error: profileError } = await client.from('profiles').select('role').eq('id', user.id).single();
  const personalOwner = process.env.MIDAS_PERSONAL_OWNER_ID?.trim() === user.id;
  if (profileError || !profile || (profile.role !== 'super_admin' && !personalOwner)) {
    return reply({ error: 'Accès refusé' }, 403);
  }
  return reply({
    error: 'MetaApi retiré du parcours opérationnel.',
    code: 'METAAPI_OPERATIONAL_PATH_RETIRED',
    state: 'unknown',
    liveTradingEnabled: false,
  }, 410);
}
