import { NextResponse } from 'next/server'

const KRAKEN_STATUS_URL = 'https://api.kraken.com/0/public/SystemStatus'

export async function GET() {
  const startedAt = Date.now()
  let marketData: 'operational' | 'degraded' = 'degraded'
  try {
    const response = await fetch(KRAKEN_STATUS_URL, {
      cache: 'no-store',
      signal: AbortSignal.timeout(5000),
    })
    const body = response.ok ? await response.json() as { error?: unknown; result?: { status?: unknown } } : null
    marketData = response.ok && Array.isArray(body?.error) && body.error.length === 0
      && body.result?.status === 'online' ? 'operational' : 'degraded'
  } catch {
    marketData = 'degraded'
  }

  const operational = marketData === 'operational'
  return NextResponse.json({
    app: 'midas',
    status: operational ? 'ok' : 'degraded',
    services: { public_market_data: marketData },
    latency_ms: Date.now() - startedAt,
    timestamp: new Date().toISOString(),
  }, {
    status: operational ? 200 : 503,
    headers: { 'Cache-Control': 'no-store' },
  })
}
