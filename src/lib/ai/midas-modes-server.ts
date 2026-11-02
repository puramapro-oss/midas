import { createServiceClient } from '@/lib/supabase/server';
import type { CoordinatorDecision } from '../agents/types';
import { buildMidasModesView, type MidasModeView } from './midas-mode-adapters';
import type { ModelObservation } from './midas-modes';

type RunRow = { input_kind?: 'synthetic' | 'unknown'; id: string; owner_id: string; pair: string; input_sha256: string; market_as_of: string;
  bridge_as_of: string; observed_at: string; connection_state: 'connected'|'degraded'|'unavailable'; error_code: string|null };
type ObservationRow = { owner_id: string; run_id: string; provider: string; model: string; observed_at: string; decision: CoordinatorDecision };

const MAX_AGE_MS = 15 * 60_000;

function restoreDecision(value: CoordinatorDecision): CoordinatorDecision {
  return { ...value, agent_results: Array.isArray(value.agent_results) ? value.agent_results.map(result => ({
    ...result, timestamp: result.timestamp instanceof Date ? result.timestamp : new Date(result.timestamp as unknown as string | number),
  })) : [] };
}
export async function loadMidasModesView(ownerId: string, now = Date.now()): Promise<MidasModeView> {
  if (!/^[A-Za-z0-9._:/-]{1,128}$/.test(ownerId) || !Number.isFinite(now)) throw new Error('MODE_VIEW_INVALID_OWNER');
  const db = createServiceClient().schema('midas');
  const runResult = await db.from('osiris_history_runs').select('id,owner_id,pair,input_sha256,market_as_of,bridge_as_of,observed_at,connection_state,error_code,input_kind')
    .eq('owner_id', ownerId).order('market_as_of', { ascending: false }).limit(1).maybeSingle();
  if (runResult.error) throw new Error('MODE_VIEW_RUN_READ_FAILED');
  const run = runResult.data as RunRow | null;
  if (!run) return buildMidasModesView(null);
  if (run.owner_id !== ownerId) throw new Error('MODE_VIEW_RUN_OWNER_MISMATCH');
  const marketAsOf = Date.parse(run.market_as_of), observedAt = Date.parse(run.observed_at), bridgeAsOf = Date.parse(run.bridge_as_of);
  const fresh = [marketAsOf, observedAt, bridgeAsOf].every(Number.isFinite) && marketAsOf <= now && observedAt <= now
    && bridgeAsOf <= now && now - marketAsOf <= MAX_AGE_MS;
  if (!fresh) return buildMidasModesView(null, [], { state: 'unavailable', errorCode: 'STALE_OR_INVALID_RUN', observedAt: null });
  if (run.connection_state === 'unavailable' || run.input_kind !== 'synthetic') return buildMidasModesView(null, [], {
    state: 'unavailable', errorCode: run.connection_state === 'unavailable' ? 'SERVER_OBSERVATIONS_NOT_CONNECTED' : 'INPUT_PROVENANCE_UNQUALIFIED', observedAt,
  }, run.input_kind === 'synthetic' ? 'synthetic' : 'unknown');
  const observationResult = await db.from('mode_observations').select('owner_id,run_id,provider,model,observed_at,decision')
    .eq('owner_id', ownerId).eq('run_id', run.id).order('observed_at', { ascending: false }).limit(8);
  if (observationResult.error) throw new Error('MODE_VIEW_OBSERVATION_READ_FAILED');
  const rows = (observationResult.data ?? []) as ObservationRow[];
  if (rows.some(row => row.owner_id !== ownerId || row.run_id !== run.id)) throw new Error('MODE_VIEW_OBSERVATION_SCOPE_MISMATCH');
  const observations = rows.map((row): ModelObservation => ({
    ownerId: row.owner_id, provider: row.provider, model: row.model, inputSha256: run.input_sha256,
    marketAsOf, observedAt: Date.parse(row.observed_at), decision: restoreDecision(row.decision),
  }));
  return buildMidasModesView({ ownerId, pair: run.pair, inputSha256: run.input_sha256,
    marketAsOf, now, maxAgeMs: MAX_AGE_MS }, observations, {
    state: run.connection_state, errorCode: run.connection_state === 'degraded' ? 'SERVER_OBSERVATIONS_DEGRADED' : null, observedAt,
  }, run.input_kind);
}
