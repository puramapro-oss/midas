import { NextResponse } from 'next/server';
import { z } from 'zod';
import { fetchKlinesWithSource } from '@/lib/exchange/binance-public';

const querySchema = z.object({
  pair: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{1,15}\/[A-Z0-9]{1,15}$/),
  timeframe: z.enum(['1m', '5m', '15m', '1h', '4h', '1d']).default('1h'),
  limit: z.coerce.number().int().min(10).max(500).default(200),
});
export async function GET(request: Request) {
  const headers: Record<string, string> = { 'Cache-Control': 'no-store' };
  try {
    const { searchParams } = new URL(request.url);
    const parsed = querySchema.safeParse({ pair: searchParams.get('pair'),
      timeframe: searchParams.get('timeframe') ?? '1h', limit: searchParams.get('limit') ?? '200' });
    if (!parsed.success) return NextResponse.json({ error: 'Paramètres invalides' }, { status: 400, headers });
    const { pair, timeframe, limit } = parsed.data;
    const result = await fetchKlinesWithSource(pair, timeframe, limit, undefined, { signal: request.signal });
    if (!result.candles.length) {
      if (result.read.retry_after_ms !== undefined) headers['Retry-After'] = String(Math.ceil(result.read.retry_after_ms / 1000));
      const status = request.signal.aborted ? 499 : result.read.reason === 'timeout' ? 504 : result.read.retry_after_ms !== undefined ? 429 : 503;
      return NextResponse.json({ ...result, timeframe, error: 'Données indisponibles pour cette paire' }, { status, headers });
    }
    return NextResponse.json({ ...result, timeframe }, { headers });
  } catch {
    return NextResponse.json({ error: 'Lecture du marché indisponible' }, { status: 503, headers });
  }
}
