import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { readAllHeartbeats, readRecentSignals } from '@/lib/agents/agent-bus';

// Le middleware bloque déjà cette route (D2=A) ; cette garde est une
// défense en profondeur si la liste EDUCATION_ONLY_API_PREFIXES évolue.
async function getAuthUser() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  return user;
}

export async function GET() {
  try {
    const user = await getAuthUser();
    if (!user) {
      return NextResponse.json({ error: 'Non autorisé' }, { status: 401 });
    }
    const [agents, signals] = await Promise.all([
      readAllHeartbeats(),
      readRecentSignals(30),
    ]);

    const now = Date.now();
    // Mark agents as 'stopped' if heartbeat older than 90s
    const enriched = agents.map((a) => ({
      ...a,
      status:
        a.status === 'error'
          ? 'error'
          : a.last_beat_ms === 0
          ? 'stopped'
          : now - a.last_beat_ms > 90_000
            ? 'stopped'
            : a.status,
      seconds_since_last_beat: a.last_beat_ms === 0 ? null : Math.round((now - a.last_beat_ms) / 1000),
    }));

    return NextResponse.json({
      agents: enriched,
      signals,
      total_agents: enriched.length,
      running: enriched.filter((a) => a.status === 'running').length,
      ts: now,
    });
  } catch {
    return NextResponse.json({ error: 'AGENT_STATUS_UNAVAILABLE', available: false }, { status: 503, headers: { 'Cache-Control': 'private, no-store' } });
  }
}
