import { NextRequest, NextResponse } from 'next/server';
import { createReadOnlyServerClient as createServerClient } from '@/lib/supabase/request-client';
import { cookies } from 'next/headers';
import { z } from 'zod';

const headers = { 'Cache-Control': 'private, no-store' };

async function getAuthClient() {
  const cookieStore = await cookies();
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      // public schema
      cookies: {
        getAll() { return cookieStore.getAll(); },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options)
            );
          } catch { /* ignore */ }
        },
      },
    }
  );
}

export async function GET() {
  try {
    const supabase = await getAuthClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) {
      return NextResponse.json({ error: 'Non authentifié' }, { status: 401, headers });
    }

    const { data: notifs, error } = await supabase
      .from('notifications')
      .select('*')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(50);

    if (error) {
      return NextResponse.json({ error: 'Notifications indisponibles.' }, { status: 503, headers });
    }

    const unread = (notifs ?? []).filter((n) => !n.read).length;
    return NextResponse.json({ notifications: notifs ?? [], unread }, { headers });
  } catch {
    return NextResponse.json({ error: 'Notifications indisponibles.' }, { status: 503, headers });
  }
}

const patchSchema = z.object({
  ids: z.array(z.string().uuid()).min(1).max(100).optional(),
  all: z.boolean().optional(),
}).strict().refine(value => value.all === true || Boolean(value.ids?.length));

export async function PATCH(req: NextRequest) {
  try {
    const supabase = await getAuthClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) {
      return NextResponse.json({ error: 'Non authentifié' }, { status: 401, headers });
    }

    const parsed = patchSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'Sélection de notifications invalide.' }, { status: 400, headers });
    const body = parsed.data;

    let query = supabase.from('notifications').update({ read: true }).eq('user_id', user.id);
    if (!body.all && body.ids && body.ids.length > 0) {
      query = query.in('id', body.ids);
    }
    const { error } = await query;
    if (error) {
      return NextResponse.json({ error: 'Mise à jour des notifications indisponible.' }, { status: 503, headers });
    }
    return NextResponse.json({ ok: true }, { headers });
  } catch {
    return NextResponse.json({ error: 'Mise à jour des notifications indisponible.' }, { status: 503, headers });
  }
}
