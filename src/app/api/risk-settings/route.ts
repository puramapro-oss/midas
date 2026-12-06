import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { createReadOnlyServerClient } from '@/lib/supabase/request-client';
import { createServiceClient } from '@/lib/supabase/server';
import { providerRiskCeilings, riskProviderSchema, riskSettingsPatchSchema, validateAgainstCeilings } from '@/lib/live-execution/risk-settings';

const CACHE_HEADERS = { 'Cache-Control': 'no-store, max-age=0' };
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: CACHE_HEADERS });
const PUBLIC_ORIGIN_VARIABLES = ['AUTH_URL', 'NEXTAUTH_URL', 'SITE_URL', 'NEXT_PUBLIC_SITE_URL', 'NEXT_PUBLIC_APP_URL'] as const;

function normalizedOrigin(value: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    const loopback = url.hostname === '127.0.0.1' || url.hostname === 'localhost';
    if (url.username || url.password || (url.protocol !== 'https:' && !(loopback && url.protocol === 'http:'))) return null;
    return url.origin;
  } catch { return null; }
}

function mutationOriginAllowed(request: Request): boolean {
  const origin = request.headers.get('origin');
  if (!origin) return true;
  const candidate = normalizedOrigin(origin);
  if (!candidate) return false;
  const allowed = new Set<string>();
  const requestOrigin = normalizedOrigin(request.url);
  if (requestOrigin) allowed.add(requestOrigin);
  for (const name of PUBLIC_ORIGIN_VARIABLES) {
    const configured = normalizedOrigin(process.env[name]?.trim() ?? null);
    if (configured) allowed.add(configured);
  }
  return allowed.has(candidate);
}

async function authenticatedClient() {
  const cookieStore = await cookies();
  const client = createReadOnlyServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { cookies: { getAll: () => cookieStore.getAll() }, db: { schema: 'midas' } },
  );
  const { data: { user }, error } = await client.auth.getUser();
  return { client, user: error ? null : user };
}

function serialize(row: Record<string, unknown> | null) {
  if (!row) return null;
  return {
    maxOrderNotional: Number(row.max_order_notional), maxExposure: Number(row.max_exposure),
    maxDailyLoss: Number(row.max_daily_loss), maxOpenPositions: Number(row.max_open_positions),
    maxLeverage: Number(row.max_leverage), maxDataAgeMs: Number(row.max_data_age_ms),
    maxSpreadBps: Number(row.max_spread_bps), maxSlippageBps: Number(row.max_slippage_bps),
    emergencyStop: row.emergency_stop === true, version: Number(row.version), updatedAt: row.updated_at,
  };
}

export async function GET(request: Request) {
  const { client, user } = await authenticatedClient();
  if (!user) return reply({ error: 'Non authentifié' }, 401);
  const parsedProvider = riskProviderSchema.safeParse(new URL(request.url).searchParams.get('provider'));
  if (!parsedProvider.success) return reply({ error: 'Fournisseur invalide' }, 400);
  const ceiling = providerRiskCeilings(parsedProvider.data);
  const { data, error } = await client.from('user_risk_settings').select(
    'max_order_notional,max_exposure,max_daily_loss,max_open_positions,max_leverage,max_data_age_ms,max_spread_bps,max_slippage_bps,emergency_stop,version,updated_at',
  ).eq('provider', parsedProvider.data).maybeSingle();
  if (error) return reply({ error: 'Réglages indisponibles', state: 'unknown' }, 503);
  return reply({ provider: parsedProvider.data, configured: ceiling.configured,
    ceilings: ceiling.configured ? ceiling.ceilings : null, settings: serialize(data as Record<string, unknown> | null),
    liveTradingEnabled: process.env.LIVE_TRADING_ENABLED === 'true' });
}

export async function PATCH(request: Request) {
  if (!mutationOriginAllowed(request)) return reply({ error: 'Origine refusée' }, 403);
  const { user } = await authenticatedClient();
  if (!user) return reply({ error: 'Non authentifié' }, 401);
  const parsed = riskSettingsPatchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return reply({ error: 'Réglages invalides', details: parsed.error.flatten() }, 400);
  const { provider, expectedVersion, ...settings } = parsed.data;
  const ceiling = providerRiskCeilings(provider);
  if (!ceiling.configured) return reply({ error: 'Plafonds serveur non configurés', state: 'unavailable' }, 503);
  const exceeded = validateAgainstCeilings(settings, ceiling.ceilings);
  if (exceeded.length) return reply({ error: 'Un plafond de sécurité serveur serait dépassé', fields: exceeded }, 422);

  const service = createServiceClient().schema('midas');
  const { data, error } = await service.rpc('save_user_risk_settings', {
    p_user_id: user.id, p_provider: provider, p_expected_version: expectedVersion,
    p_max_order_notional: settings.maxOrderNotional, p_max_exposure: settings.maxExposure,
    p_max_daily_loss: settings.maxDailyLoss, p_max_open_positions: settings.maxOpenPositions,
    p_max_leverage: settings.maxLeverage, p_max_data_age_ms: settings.maxDataAgeMs,
    p_max_spread_bps: settings.maxSpreadBps, p_max_slippage_bps: settings.maxSlippageBps,
    p_emergency_stop: settings.emergencyStop,
    p_ceiling_max_order_notional: ceiling.ceilings.maxOrderNotional, p_ceiling_max_exposure: ceiling.ceilings.maxExposure,
    p_ceiling_max_daily_loss: ceiling.ceilings.maxDailyLoss, p_ceiling_max_open_positions: ceiling.ceilings.maxOpenPositions,
    p_ceiling_max_leverage: ceiling.ceilings.maxLeverage, p_ceiling_max_data_age_ms: ceiling.ceilings.maxDataAgeMs,
    p_ceiling_max_spread_bps: ceiling.ceilings.maxSpreadBps, p_ceiling_max_slippage_bps: ceiling.ceilings.maxSlippageBps,
  });
  if (error || !data) return reply({ error: error?.code === '40001' ? 'Réglages modifiés ailleurs. Recharge la page.' : 'Sauvegarde non confirmée', state: 'unknown' }, error?.code === '40001' ? 409 : 503);
  return reply({ provider, settings: serialize(data as unknown as Record<string, unknown>),
    liveTradingEnabled: process.env.LIVE_TRADING_ENABLED === 'true' });
}
