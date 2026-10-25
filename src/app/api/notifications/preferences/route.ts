import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { z } from 'zod';

const headers = { 'Cache-Control': 'private, no-store' };

// GET: notification preferences
export async function GET() {
  try {
    const supabase = await createClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return NextResponse.json({ error: 'Non autorisé' }, { status: 401, headers });

    const { data: prefs, error } = await supabase.schema('midas').from('notification_preferences')
      .select('*').eq('user_id', user.id).maybeSingle();
    if (error) return NextResponse.json({ error: 'Préférences indisponibles.' }, { status: 503, headers });

    if (!prefs) {
      // Concurrent initial reads must not overwrite preferences already saved.
      const { error: insertError } = await supabase.schema('midas').from('notification_preferences')
        .upsert({ user_id: user.id }, { onConflict: 'user_id', ignoreDuplicates: true });
      if (insertError) return NextResponse.json({ error: 'Préférences indisponibles.' }, { status: 503, headers });
      const { data: newPrefs, error: readError } = await supabase.schema('midas').from('notification_preferences')
        .select('*').eq('user_id', user.id).single();
      if (readError || !newPrefs) return NextResponse.json({ error: 'Préférences indisponibles.' }, { status: 503, headers });
      return NextResponse.json({ preferences: newPrefs }, { headers });
    }

    return NextResponse.json({ preferences: prefs }, { headers });
  } catch {
    return NextResponse.json({ error: 'Préférences indisponibles.' }, { status: 503, headers });
  }
}

const updateSchema = z.object({
  preferred_hour: z.number().int().min(0).max(23).optional(),
  preferred_days: z.array(z.number().int().min(0).max(6)).optional(),
  frequency: z.enum(['low', 'normal', 'high']).optional(),
  notification_style: z.enum(['encouraging', 'informative', 'warm']).optional(),
  email_enabled: z.boolean().optional(),
  push_enabled: z.boolean().optional(),
  trading_signals: z.boolean().optional(),
  community_updates: z.boolean().optional(),
  marketing: z.boolean().optional(),
  paused_until: z.iso.datetime({ offset: true }).nullable().optional(),
}).strict().refine(value => Object.keys(value).length > 0);

// PATCH: update preferences
export async function PATCH(req: NextRequest) {
  try {
    const supabase = await createClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return NextResponse.json({ error: 'Non autorisé' }, { status: 401, headers });

    const body = await req.json().catch(() => null);
    const parsed = updateSchema.safeParse(body);
    if (!parsed.success) return NextResponse.json({ error: 'Données invalides' }, { status: 400, headers });

    // Ensure row exists
    const { data: updated, error } = await supabase.schema('midas').from('notification_preferences')
      .upsert({ user_id: user.id, ...parsed.data }, { onConflict: 'user_id' }).select().single();
    if (error || !updated) return NextResponse.json({ error: 'Enregistrement des préférences indisponible.' }, { status: 503, headers });

    return NextResponse.json({ preferences: updated }, { headers });
  } catch {
    return NextResponse.json({ error: 'Enregistrement des préférences indisponible.' }, { status: 503, headers });
  }
}
