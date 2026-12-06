import { type NextRequest, NextResponse } from 'next/server';
import { assertCronAuth } from '@/lib/cron-auth';
import { reconcilePendingLiveIntents } from '@/lib/live-execution/reconciliation';
import { resolveLiveExecutionAuthority } from '@/lib/live-execution/authority';

export const dynamic = 'force-dynamic';
export async function GET(request: NextRequest) {
  const unauthorized = assertCronAuth(request);
  if (unauthorized) return unauthorized;
  try {
    const result = await reconcilePendingLiveIntents();
    return NextResponse.json(result, { status: result.busy || result.unknown > 0 ? 503 : 200,
      headers: { 'Cache-Control': 'private, no-store' } });
  } catch {
    const authority = resolveLiveExecutionAuthority(process.env);
    return NextResponse.json({ enabled: authority.allowed, mode: 'observation_only',
      reason: authority.allowed ? null : authority.reason, error: 'LIVE_RECONCILIATION_UNAVAILABLE' }, { status: 503,
      headers: { 'Cache-Control': 'private, no-store' } });
  }
}
