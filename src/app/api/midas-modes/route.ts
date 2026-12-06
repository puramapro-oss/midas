import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { loadMidasModesView } from '@/lib/ai/midas-modes-server';

export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie' };

/** Read-only contract discovery. No query/body can select an owner, inject a
 * model response, call a provider, save a setting or grant execution authority. */
export async function GET() {
  try {
    const client = await createClient();
    const { data: { user }, error } = await client.auth.getUser();
    if (error || !user) return NextResponse.json({ error: 'UNAUTHENTICATED' }, { status: 401, headers });
    return NextResponse.json(await loadMidasModesView(user.id), { headers });
  } catch {
    return NextResponse.json({ error: 'MODE_CONTRACT_UNAVAILABLE' }, { status: 503, headers });
  }
}
