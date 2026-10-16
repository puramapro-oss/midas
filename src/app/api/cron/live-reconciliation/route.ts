import { type NextRequest, NextResponse } from 'next/server';
import { assertCronAuth } from '@/lib/cron-auth';
import { reconcilePendingLiveIntents } from '@/lib/live-execution/reconciliation';

export const dynamic = 'force-dynamic';
export async function GET(request: NextRequest) {
  const unauthorized = assertCronAuth(request);
  if (unauthorized) return unauthorized;
  try {
    const result = await reconcilePendingLiveIntents();
    return NextResponse.json(result, { status: result.unknown > 0 ? 503 : 200,
      headers: { 'Cache-Control': 'private, no-store' } });
  } catch {
    return NextResponse.json({ enabled: true, error: 'LIVE_RECONCILIATION_UNAVAILABLE' }, { status: 503,
      headers: { 'Cache-Control': 'private, no-store' } });
  }
}
