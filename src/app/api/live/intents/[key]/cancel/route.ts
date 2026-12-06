import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { createReadOnlyServerClient } from '@/lib/supabase/request-client';
import { cancelAuthorizedLiveIntent } from '@/lib/live-execution/cancel';

const headers = { 'Cache-Control': 'private, no-store' };
export async function POST(request: Request, context: { params: Promise<{ key: string }> }) {
  const origin = request.headers.get('origin');
  if (origin) {
    try { if (new URL(origin).origin !== new URL(request.url).origin && new URL(origin).origin !== new URL(process.env.SITE_URL!).origin) {
      return NextResponse.json({ state: 'rejected', reason: 'ORIGIN_REJECTED' }, { status: 403, headers });
    } } catch { return NextResponse.json({ state: 'rejected', reason: 'ORIGIN_REJECTED' }, { status: 403, headers }); }
  }
  const store = await cookies();
  const client = createReadOnlyServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { cookies: { getAll: () => store.getAll() } });
  const { data: { user }, error } = await client.auth.getUser();
  if (error || !user) return NextResponse.json({ state: 'rejected', reason: 'AUTHENTICATION_REQUIRED' }, { status: 401, headers });
  const { key } = await context.params;
  if (key.length < 8 || key.length > 512) return NextResponse.json({ state: 'rejected', reason: 'INVALID_DURABLE_KEY' }, { status: 400, headers });
  const result = await cancelAuthorizedLiveIntent(user.id, key);
  return NextResponse.json(result, { status: result.state === 'canceled' ? 200 : result.state === 'unknown' ? 202 : 403, headers });
}
