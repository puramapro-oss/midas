import { type NextRequest, NextResponse } from 'next/server';
import { assertCronAuth } from '@/lib/cron-auth';
import { getBrokerReadiness } from '@/lib/brokers/server-readiness';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const unauthorized = assertCronAuth(request);
  if (unauthorized) return unauthorized;

  const result = await getBrokerReadiness();
  return NextResponse.json(result, {
    status: result.success ? 200 : 503,
    headers: { 'Cache-Control': 'private, no-store' },
  });
}
