import { NextRequest, NextResponse } from 'next/server';
import { assertCronAuth } from '@/lib/cron-auth';
import { monitorAllPaperPositions } from '@/lib/trading/trade-monitor';

// Five-minute sampling is not continuous stop protection or an executable fill.
export async function GET(request: NextRequest) {
  const unauthorized = assertCronAuth(request);
  if (unauthorized) return unauthorized;
  const headers = { 'Cache-Control': 'private, no-store' };
  try {
    const result = await monitorAllPaperPositions();
    return NextResponse.json({ ...result, success: result.errors.length === 0,
      monitoring: 'periodic_observation', is_paper: true }, { status: result.errors.length ? 503 : 200, headers });
  } catch {
    return NextResponse.json({ success: false, error: 'Paper monitoring unavailable',
      monitoring: 'periodic_observation' }, { status: 503, headers });
  }
}
