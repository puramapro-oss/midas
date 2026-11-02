import type { CoordinatorDecision } from '../agents/types';
import { MIDAS_MODES, prepareMidasMode, type MidasMode, type ModeContext, type ModelObservation } from './midas-modes';

export const JEV_GROK_REQUIREMENTS = Object.freeze([
  'Version du guide Jev et droits d’utilisation à qualifier',
  'Rôles, entrées et sorties des six bots attendus',
  'Identifiants des modèles Grok et contrat fournisseur autorisé',
  'Sources autorisées, horodatage et empreinte du même instantané de marché',
  'Cadence, budget et règles de traitement des erreurs',
]);

/** Independent boundary for existing server observations. No provider SDK,
 * prompt, broker transport or client-supplied analysis is executed here. */
export function adaptCoordinatorObservation(
  metadata: Omit<ModelObservation, 'decision'>,
  decision: CoordinatorDecision,
): ModelObservation {
  // Own the snapshot, including Dates; later caller mutations must not retarget it.
  return structuredClone({ ...metadata, decision });
}

export interface MidasModeView {
  version: 'midas.modes-view/1';
  orderAuthority: false;
  provenance: { inputKind: 'synthetic' | 'unknown'; realDataVerified: false };
  freshness: { expiresAt: number | null };
  quota: { status: 'unknown'; remaining: null; resetAt: null };
  connection: { state: 'connected' | 'degraded' | 'unavailable'; errorCode: string | null; observedAt: number | null };
  parameters: { maxAgeMs: number; maxObservations: 8; readOnly: true };
  history: Array<{ mode: MidasMode; status: 'analysis_only' | 'unavailable'; observedAt: number | null; modelCount: number }>;
  modes: Array<{
    id: MidasMode;
    label: string;
    receipt: ReturnType<typeof prepareMidasMode>;
    market: { pair: string; asOf: number; inputSha256: string } | null;
    missing: readonly string[];
  }>;
}

/** Authenticated server supplies context and observations, never query/body
 * fields. Missing sources remain unavailable, with no synthetic market data. */
export function buildMidasModesView(context: ModeContext | null, observations: readonly ModelObservation[] = [],
  connection: MidasModeView['connection'] = { state: 'unavailable', errorCode: 'SERVER_OBSERVATIONS_NOT_CONNECTED', observedAt: null },
  inputKind: 'synthetic' | 'unknown' = 'unknown'): MidasModeView {
  const invalidDate = context !== null && [context.marketAsOf, context.now].some(value =>
    !Number.isFinite(value) || value < 0 || value > 8_640_000_000_000_000);
  const unavailable = connection.state === 'unavailable';
  const unqualified = inputKind !== 'synthetic';
  const expiresAt = context && Number.isFinite(context.maxAgeMs) ? context.marketAsOf + context.maxAgeMs : null;
  if (invalidDate || unavailable || unqualified) context = null;
  const modes = (Object.keys(MIDAS_MODES) as MidasMode[]).map(id => {
      const receipt = context ? prepareMidasMode(id, context, observations) : {
        version: 'midas.analysis-modes/1' as const, mode: id, status: 'unavailable' as const,
        reason: invalidDate ? 'invalid_or_stale_context' :
          id === 'jev-grok-crypto' ? 'jev_guide_and_grok_contract_required' : unavailable ? 'server_observations_not_connected' :
          unqualified ? 'input_provenance_unqualified' : 'server_observations_not_connected',
        orderAuthority: false as const, completionVerified: false as const,
        confidenceKind: 'heuristic_uncalibrated' as const, rows: [], scoreRange: null,
      };
      return { id, label: MIDAS_MODES[id].label, receipt,
        market: context && receipt.status === 'analysis_only' ? {
          pair: context.pair, asOf: context.marketAsOf, inputSha256: context.inputSha256,
        } : null,
        missing: id === 'jev-grok-crypto' ? JEV_GROK_REQUIREMENTS : receipt.status === 'unavailable' ?
          ['Observations serveur attribuées au propriétaire, datées et comparables'] : [],
      };
    });
  return { version: 'midas.modes-view/1', orderAuthority: false, connection,
    provenance: { inputKind: inputKind === 'synthetic' ? 'synthetic' : 'unknown', realDataVerified: false },
    freshness: { expiresAt: context ? expiresAt : null },
    quota: { status: 'unknown', remaining: null, resetAt: null },
    parameters: { maxAgeMs: context?.maxAgeMs ?? 900_000, maxObservations: 8, readOnly: true },
    history: modes.map(mode => ({ mode: mode.id, status: mode.receipt.status,
      observedAt: mode.receipt.status === 'analysis_only' ? Math.max(...observations.map(value => value.observedAt)) : null,
      modelCount: mode.receipt.rows.length })), modes };
}
