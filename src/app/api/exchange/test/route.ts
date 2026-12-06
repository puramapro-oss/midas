import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { createReadOnlyServerClient as createServerClient } from '@/lib/supabase/request-client';
import { z } from 'zod';
import { createExchangeClient, isSupportedExchange } from '@/lib/exchange/ccxt-client';

const bodySchema = z.object({
  exchange: z.literal('kraken'),
  apiKey: z.string().min(10).max(500),
  apiSecret: z.string().min(10).max(500),
  testnet: z.boolean().default(false),
});

async function getAuthUser() {
  const cookieStore = await cookies();
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() { return cookieStore.getAll(); },
        setAll() {},
      },
    }
  );
  const { data: { user } } = await supabase.auth.getUser();
  return { user, supabase };
}

export async function POST(request: Request) {
  try {
    const { user } = await getAuthUser();
    if (!user) {
      return NextResponse.json({ error: 'Non autorise' }, { status: 401 });
    }

    const body = await request.json();
    const parsed = bodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Donnees invalides', details: parsed.error.flatten() }, { status: 400 });
    }

    const { exchange, apiKey, apiSecret, testnet } = parsed.data;

    if (exchange !== 'kraken' || !isSupportedExchange(exchange)) {
      return NextResponse.json(
        { connected: false, error: `Exchange non supporte: ${exchange}` },
        { status: 400 }
      );
    }
    if (testnet && (exchange === 'kraken' || exchange === 'coinbase')) {
      return NextResponse.json({ connected: false, state: 'unavailable', error: 'Sandbox indisponible' }, { status: 422 });
    }

    try {
      const client = createExchangeClient(exchange, {
        apiKey,
        secret: apiSecret,
        testnet,
      });

      // Test the connection by fetching balance
      const balance = await client.fetchBalance();
      if (!balance || !balance.total || Object.values(balance.total).some(value => typeof value !== 'number' || !Number.isFinite(value) || value < 0)) {
        return NextResponse.json({ connected: false, state: 'unknown', error: 'Solde non vérifiable' }, { status: 502 });
      }

      const totalUsd = Object.entries(balance.total ?? {})
        .filter(([, value]) => (value as number) > 0)
        .length;

      return NextResponse.json({
        connected: true,
        state: 'read_verified',
        tradingPermission: 'unknown',
        activated: false,
        assetsCount: totalUsd,
        exchange,
      });
    } catch {
      return NextResponse.json({
        connected: false,
        state: 'unknown',
        error: 'Lecture exchange non confirmée',
      }, { status: 502 });
    }
  } catch {
    return NextResponse.json({ error: 'Erreur interne', state: 'unknown' }, { status: 500 });
  }
}
