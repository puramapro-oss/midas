'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { agentStatusSchema, type AgentStatus } from './status-contract';

export function useAgentStatus() {
  const [snapshot, setSnapshot] = useState<AgentStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [now, setNow] = useState(() => Date.now());
  const active = useRef<AbortController | null>(null);
  const fetchStatus = useCallback(async () => {
    active.current?.abort();
    const controller = new AbortController(); active.current = controller;
    setLoading(true);
    try {
      const res = await fetch('/api/agents/status', { signal: controller.signal, cache: 'no-store' });
      if (!res.ok) throw Error(res.status === 403 ? 'Accès indisponible dans le mode pédagogique actuel.' : `État indisponible (HTTP ${res.status}).`);
      const parsed = agentStatusSchema.safeParse(await res.json());
      if (!parsed.success) throw Error('État non vérifiable : réponse incomplète.');
      if (!controller.signal.aborted) { setSnapshot(parsed.data); setError(null); setNow(Date.now()); }
    } catch (e) {
      if (!controller.signal.aborted) {
        setSnapshot(null); setError(e instanceof Error ? e.message : 'État indisponible.');
      }
    } finally { if (!controller.signal.aborted) setLoading(false); }
  }, []);
  useEffect(() => {
    let disposed = false;
    queueMicrotask(() => { if (!disposed) void fetchStatus(); });
    const poll = setInterval(() => void fetchStatus(), 15_000);
    const clock = setInterval(() => setNow(Date.now()), 1_000);
    return () => { disposed = true; active.current?.abort(); clearInterval(poll); clearInterval(clock); };
  }, [fetchStatus]);
  // A frozen old HTTP snapshot is never advertised as a live heartbeat.
  const verified = snapshot !== null && now - snapshot.ts < 60_000 && snapshot.ts <= now;
  return { agents: verified ? snapshot.agents : [], signals: verified ? snapshot.signals : [],
    verified, loading, now, fetchStatus, error: error ?? (snapshot && !verified ? 'État périmé, relecture nécessaire.' : null) };
}
