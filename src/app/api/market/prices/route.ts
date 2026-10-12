import { NextResponse } from 'next/server';
import { fetchMarketPrices } from '@/lib/data/market-prices';

// Explicit CoinGecko IDs. Availability is verified in each response.
const COIN_IDS = ['bitcoin', 'ethereum', 'solana', 'cardano', 'polkadot', 'chainlink', 'avalanche-2', 'polygon-ecosystem-token'];
export async function GET(request: Request) {
  const headers: Record<string, string> = { 'Cache-Control': 'no-store' };
  try {
    const result = await fetchMarketPrices(COIN_IDS, { signal: request.signal });
    if (!result.prices) {
      if (result.read.retry_after_ms !== undefined) headers['Retry-After'] = String(Math.ceil(result.read.retry_after_ms / 1000));
      const status = request.signal.aborted ? 499 : result.read.reason === 'timeout' ? 504 : result.read.retry_after_ms !== undefined ? 429 : 503;
      return NextResponse.json({ ...result, error: 'Prix indicatifs indisponibles' }, { status, headers });
    }
    return NextResponse.json(result, { headers });
  } catch {
    return NextResponse.json({ error: 'Prix indicatifs indisponibles' }, { status: 503, headers });
  }
}
