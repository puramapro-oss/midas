import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { createReadOnlyServerClient } from '@/lib/supabase/request-client';
import { executeAuthorizedLiveIntent } from '@/lib/live-execution/service';
import { loadServerLiveAdmission } from '@/lib/live-execution/server-admission';

const headers = { 'Cache-Control': 'private, no-store' };
function allowedOrigin(request: Request): boolean {
  const origin = request.headers.get('origin');
  if (!origin) return true;
  try {
    const candidate = new URL(origin).origin;
    return [new URL(request.url).origin, process.env.SITE_URL, process.env.NEXT_PUBLIC_SITE_URL].filter(Boolean)
      .some(value => new URL(value!).origin === candidate);
  } catch { return false; }
}

export async function POST(request: Request) {
  if (!allowedOrigin(request)) return NextResponse.json({ state: 'rejected', reason: 'ORIGIN_REJECTED' }, { status: 403, headers });
  const cookieStore = await cookies();
  const client = createReadOnlyServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { cookies: { getAll: () => cookieStore.getAll() } });
  const { data: { user }, error } = await client.auth.getUser();
  if (error || !user) return NextResponse.json({ state: 'rejected', reason: 'AUTHENTICATION_REQUIRED' }, { status: 401, headers });
  const result = await executeAuthorizedLiveIntent({ ownerId: user.id, request: await request.json().catch(() => null),
    environment: process.env, dependencies: { loadAdmission: loadServerLiveAdmission } });
  const status = result.state === 'confirmed' ? 200 : result.state === 'submitted' || result.state === 'unknown' ? 202 : 403;
  return NextResponse.json(result, { status, headers });
}
