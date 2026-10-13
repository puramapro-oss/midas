// =============================================================================
// MIDAS — Dune Analytics Provider
// Free tier. Exécute des queries SQL on-chain prédéfinies.
// API: https://api.dune.com/api/v1/query/{queryId}/results
// =============================================================================

import { cacheGetOrSet } from '@/lib/cache/upstash';
import { providerJSON, unavailableRead, assertText, assertFreshTimestamp } from './provider-validation';

const DUNE_BASE = 'https://api.dune.com/api/v1';
const TIMEOUT_MS = 30000;

function getKey(): string | null {
  return process.env.DUNE_API_KEY?.trim() || null;
}

async function duneFetch<T>(path: string, init?: RequestInit): Promise<T | null> {
  const key = getKey();
  if (!key) return null;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${DUNE_BASE}${path}`, {
      ...init,
      headers: {
        'X-Dune-API-Key': key,
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...(init?.headers ?? {}),
      },
      signal: ctrl.signal,
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

export interface DuneQueryResult<Row = Record<string, unknown>> {
  execution_id: string;
  query_id: number;
  state: string;
  execution_ended_at?: string;
  next_uri?: string;
  next_offset?: number;
  coverage?: 'complete' | 'partial';
  result?: {
    rows: Row[];
    metadata: {
      column_names: string[];
      row_count: number;
    };
  };
}

/**
 * Récupère les derniers résultats d'une query Dune (résultats déjà cachés côté Dune).
 * À utiliser avec les Query IDs pré-créés (exchange flows, holder distribution, etc.).
 */
export async function fetchDuneResults<Row = Record<string, unknown>>(
  queryId: number,
  cacheTtlSec = 600,
): Promise<DuneQueryResult<Row> | null> {
  if (!Number.isSafeInteger(queryId) || queryId <= 0 || !Number.isSafeInteger(cacheTtlSec) || cacheTtlSec <= 0 || cacheTtlSec > 86400) unavailableRead('invalid_payload');
  const key = getKey();
  if (!key) unavailableRead('not_configured');
  const validate = (data: DuneQueryResult<Row>) => {
    if (data?.query_id !== queryId) unavailableRead('invalid_payload');
    assertText(data.execution_id);
    if (data.state === 'QUERY_STATE_PENDING' || data.state === 'QUERY_STATE_EXECUTING') unavailableRead('pending_result', 'unknown');
    if (data.state !== 'QUERY_STATE_COMPLETED' || !Array.isArray(data.result?.rows) || !Array.isArray(data.result?.metadata?.column_names)) unavailableRead('invalid_payload');
    if (data.result.metadata.row_count !== data.result.rows.length) unavailableRead('incomplete_result', 'unknown');
    assertFreshTimestamp(Date.parse(data.execution_ended_at ?? ''), cacheTtlSec * 1000);
    return { ...data, coverage: data.next_uri || data.next_offset != null ? 'partial' as const : 'complete' as const };
  };
  return validate(await cacheGetOrSet(
    `dune:results:v2:${queryId}`,
    async (signal) => validate(await providerJSON(`${DUNE_BASE}/query/${queryId}/results`, { signal, headers: { 'X-Dune-API-Key': key } }) as DuneQueryResult<Row>),
    cacheTtlSec,
  ));
}

/**
 * Lance une exécution fraîche d'une query Dune (consomme du crédit).
 */
export async function executeDuneQuery(queryId: number): Promise<{ execution_id: string } | null> {
  return duneFetch<{ execution_id: string }>(`/query/${queryId}/execute`, { method: 'POST' });
}
