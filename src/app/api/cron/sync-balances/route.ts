import { NextRequest, NextResponse } from 'next/server';
import { assertCronAuth } from '@/lib/cron-auth';

export async function GET(request: NextRequest) {
  const unauthorized = assertCronAuth(request);
  if (unauthorized) return unauthorized;

  return NextResponse.json({
    success: false,
    state: 'unavailable',
    error: 'Synchronisation désactivée tant que la relecture et le rapprochement Kraken ne sont pas atomiques.',
  }, { status: 503 });
}
