import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { createReadOnlyServerClient } from '@/lib/supabase/request-client';
import {
  assertVantageMetaApiIdentity,
  createVantageMetaApiReadonlyConnector,
} from '@/lib/brokers/metaapi/server-config';

const CACHE_HEADERS = { 'Cache-Control': 'private, no-store' };

const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: CACHE_HEADERS });

export async function GET() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !supabaseAnonKey) {
    return reply({ status: 'unavailable', liveTradingEnabled: false,
      error: 'Authentification staging indisponible' }, 503);
  }
  const cookieStore = await cookies();
  const client = createReadOnlyServerClient(
    supabaseUrl,
    supabaseAnonKey,
    { cookies: { getAll: () => cookieStore.getAll() } },
  );
  const { data: { user }, error: userError } = await client.auth.getUser();
  if (userError || !user) return reply({ error: 'Non autorisé' }, 401);

  const { data: profile, error: profileError } = await client
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .single();
  if (profileError || profile?.role !== 'super_admin') return reply({ error: 'Accès refusé' }, 403);

  let connector: ReturnType<typeof createVantageMetaApiReadonlyConnector> | undefined;
  try {
    connector = createVantageMetaApiReadonlyConnector(user.id);
    await connector.connect();
    const provisioning = await connector.getProvisioningStatus();
    assertVantageMetaApiIdentity(provisioning);
    const account = await connector.getAccountDetails();
    const positions = await connector.getPositions();
    const end = new Date();
    const start = new Date(end.getTime() - 30 * 24 * 60 * 60 * 1000);
    const history = await connector.getHistory(start, end, 50);
    const quote = await connector.getMarketSnapshot('EUR/USD');

    return reply({
      status: 'connected',
      provider: 'MetaApi',
      broker: 'Vantage',
      account: {
        currency: account.currency,
        balance: account.balance,
        equity: account.equity,
        margin: account.margin,
        freeMargin: account.freeMargin,
      },
      positions,
      recentDeals: history,
      quote,
      provisioning: {
        name: provisioning.name,
        server: provisioning.server,
        platform: provisioning.platform,
        state: provisioning.state,
        connectionStatus: provisioning.connectionStatus,
      },
      credentialMode: 'unverified',
      liveTradingEnabled: false,
      observedAt: new Date().toISOString(),
    });
  } catch {
    return reply({ status: 'unavailable', liveTradingEnabled: false,
      error: 'Données Vantage temporairement indisponibles' }, 503);
  } finally {
    await connector?.disconnect().catch(() => undefined);
  }
}
