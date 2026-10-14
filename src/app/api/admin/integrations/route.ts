import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { createReadOnlyServerClient as createServerClient } from '@/lib/supabase/request-client';
import { SUPER_ADMIN_EMAIL } from '@/lib/utils/constants';
import { getIntegrationConfiguration, getRequiredEnvironmentErrors, KEYLESS_DATA_SOURCES } from '@/lib/integrations/registry';

export async function GET() {
  const cookieStore = await cookies();
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { cookies: { getAll: () => cookieStore.getAll(), setAll() {} } },
  );
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Non autorise' }, { status: 401 });
  if (user.email !== SUPER_ADMIN_EMAIL) return NextResponse.json({ error: 'Acces refuse' }, { status: 403 });

  const integrations = getIntegrationConfiguration();
  return NextResponse.json({
    ready: null,
    readiness_evidence: 'not_probed',
    configuration: {
      core: getRequiredEnvironmentErrors('core'),
      ai: getRequiredEnvironmentErrors('ai'),
      payment: getRequiredEnvironmentErrors('payment'),
    },
    integrations,
    keyless_data_sources: KEYLESS_DATA_SOURCES,
    exchange_credentials: 'Configured per user through encrypted exchange connections; never exposed here.',
    isolated_brokers: ['Binance', 'FundedNext', 'MetaApi / MetaTrader'],
    broker_live_activation: 'disabled_by_niyama',
  }, { headers: { 'Cache-Control': 'private, no-store' } });
}
