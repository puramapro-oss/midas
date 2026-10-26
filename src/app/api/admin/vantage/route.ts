import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { createReadOnlyServerClient } from '@/lib/supabase/request-client';
import { BrokerReadError } from '@/lib/data/broker-read';
import {
  assertVantageMetaApiIdentity,
  assertVantageMetaApiTradingAccount,
  createVantageMetaApiReadonlyConnector,
  VANTAGE_METAAPI_IDENTITY,
} from '@/lib/brokers/metaapi/server-config';

const CACHE_HEADERS = { 'Cache-Control': 'private, no-store' };

const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: CACHE_HEADERS });

export async function GET() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !supabaseAnonKey) {
    return reply({ status: 'unavailable', liveTradingEnabled: false,
      error: 'Authentification indisponible' }, 503);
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
  const personalOwner = process.env.MIDAS_PERSONAL_OWNER_ID?.trim() === user.id;
  if (profileError || !profile || (profile.role !== 'super_admin' && !personalOwner)) {
    return reply({ error: 'Accès refusé' }, 403);
  }

  let connector: ReturnType<typeof createVantageMetaApiReadonlyConnector> | undefined;
  try {
    connector = createVantageMetaApiReadonlyConnector(user.id);
    await connector.connect();
    const account = await connector.getAccountDetails();
    if (account.server !== VANTAGE_METAAPI_IDENTITY.server) throw new Error('Account server mismatch');
    let tradingPermission: 'enabled' | 'disabled' = 'disabled';
    try {
      assertVantageMetaApiTradingAccount(account);
      tradingPermission = 'enabled';
    } catch {
      tradingPermission = 'disabled';
    }
    let provisioning: Awaited<ReturnType<typeof connector.getProvisioningStatus>> | null = null;
    try {
      provisioning = await connector.getProvisioningStatus();
      assertVantageMetaApiIdentity(provisioning);
    } catch (error) {
      // The read-only account token need not have provisioning permissions.
      // Account identity remains checked above; every other failure stays closed.
      if (!(error instanceof BrokerReadError) || error.status !== 403) throw error;
    }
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
      accountServer: account.server,
      provisioningStatus: provisioning ? 'verified' : 'scope_denied',
      provisioning: provisioning ? {
        name: provisioning.name,
        server: provisioning.server,
        platform: provisioning.platform,
        state: provisioning.state,
        connectionStatus: provisioning.connectionStatus,
      } : null,
      tradingPermission,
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
