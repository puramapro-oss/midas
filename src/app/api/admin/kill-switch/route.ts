import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { createReadOnlyServerClient as createServerClient } from '@/lib/supabase/request-client';
import { z } from 'zod';
import { SUPER_ADMIN_EMAIL } from '@/lib/utils/constants';
import { createServiceClient } from '@/lib/supabase/server';

async function getAuthClient() {
  const cookieStore = await cookies();
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() { return cookieStore.getAll(); },
        setAll() {},
      },
    }
  );
  const { data: { user } } = await supabase.auth.getUser();
  return { user, supabase };
}

const bodySchema = z.object({
  halted: z.boolean(),
  reason: z.string().max(500).optional(),
});

export async function GET() {
  const { user } = await getAuthClient();
  if (!user) {
    return NextResponse.json({ error: 'Non autorise' }, { status: 401 });
  }
  if (user.email !== SUPER_ADMIN_EMAIL) {
    return NextResponse.json({ error: 'Acces refuse' }, { status: 403 });
  }

  const supabase = createServiceClient();
  const { data, error } = await supabase
    .from('system_settings')
    .select('trading_halted, halted_reason, halted_at')
    .eq('id', 1)
    .single();

  if (error || !data) {
    return NextResponse.json({ error: 'Etat du kill-switch indisponible' }, { status: 503 });
  }

  return NextResponse.json(data);
}

export async function POST(request: Request) {
  const { user, supabase } = await getAuthClient();
  if (!user) {
    return NextResponse.json({ error: 'Non autorise' }, { status: 401 });
  }
  if (user.email !== SUPER_ADMIN_EMAIL) {
    return NextResponse.json({ error: 'Acces refuse' }, { status: 403 });
  }

  const json = await request.json().catch(() => null);
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Donnees invalides', details: parsed.error.flatten() }, { status: 400 });
  }

  // RPC SECURITY DEFINER (migration 011) : revérifie profiles.role='super_admin'
  // côté DB, indépendamment de ce check applicatif — défense en profondeur.
  const { error } = await supabase.rpc('set_kill_switch', {
    p_halted: parsed.data.halted,
    p_reason: parsed.data.reason ?? null,
  });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 403 });
  }

  return NextResponse.json({ ok: true, halted: parsed.data.halted });
}
