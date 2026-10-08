import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

export async function GET(request: Request) {
  try {
    // Verify CRON_SECRET
    const authHeader = request.headers.get('authorization');
    const cronSecret = process.env.CRON_SECRET;

    if (!cronSecret || authHeader !== `Bearer ${cronSecret}`) {
      return NextResponse.json({ error: 'Non autorise' }, { status: 401 });
    }

    const adminSupabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
      { db: { schema: 'public' } }
    );

    const now = new Date();
    const nextReset = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();

    // Each counter has its own expiry. Never broaden a failed filtered update.
    const updated = new Set<string>();
    for (const counter of ['questions', 'trades'] as const) {
      const { data, error } = await adminSupabase.from('profiles')
        .update({ [`daily_${counter}_used`]: 0, [`daily_${counter}_reset_at`]: nextReset })
        .lt(`daily_${counter}_reset_at`, now.toISOString())
        .select('id');
      if (error || !Array.isArray(data)) {
        return NextResponse.json({ error: 'Erreur reset compteurs' }, { status: 500 });
      }
      for (const row of data) updated.add(row.id);
    }
    return NextResponse.json({ updated: updated.size, mode: 'selective_reset', timestamp: now.toISOString() });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Erreur interne';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
