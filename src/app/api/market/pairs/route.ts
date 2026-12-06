import { NextResponse } from 'next/server';

const SUPPORTED_PAIRS: Record<string, string[]> = {
  kraken: [
    'BTC/USDT', 'ETH/USDT', 'SOL/USDT', 'XRP/USDT', 'ADA/USDT',
    'BTC/USD', 'ETH/USD', 'SOL/USD', 'XRP/USD', 'ADA/USD',
    'DOGE/USD', 'DOT/USD', 'AVAX/USD', 'LINK/USD', 'UNI/USD',
    'ATOM/USD', 'BTC/EUR', 'ETH/EUR',
  ],
};

const CACHE_MAX_AGE = 3600; // 1 hour — pairs rarely change

export async function GET() {
  try {
    return NextResponse.json(
      { pairs: SUPPORTED_PAIRS, source: 'static_catalog', availability: 'UNVERIFIED', executable: false },
      {
        headers: {
          'Cache-Control': `public, s-maxage=${CACHE_MAX_AGE}, stale-while-revalidate=${CACHE_MAX_AGE * 2}`,
        },
      }
    );
  } catch {
    return NextResponse.json({ error: 'Catalogue indisponible' }, { status: 500 });
  }
}
