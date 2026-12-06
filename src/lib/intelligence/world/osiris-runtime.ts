import { createHash } from 'node:crypto';
import type { CoordinatorDecision } from '../../agents/types';
import { adaptOsirisHistoryForMidas } from './osiris-history-boundary';
import type { OsirisHistoryBatchInput, OsirisHistoryBridgeResult } from './osiris-history-contracts';

export interface OsirisRunRecord {
  id: string; ownerId: string; pair: string; inputSha256: string;
  marketAsOf: number; bridgeAsOf: number; observedAt: number;
  connectionState: 'connected' | 'degraded' | 'unavailable'; errorCode: string | null;
  inputKind: 'synthetic';
  bridge: OsirisHistoryBridgeResult;
}
export interface OsirisRuntimeRepository {
  insertRun(record: Omit<OsirisRunRecord, 'id'>): Promise<{ status: 'inserted' | 'replayed'; run: OsirisRunRecord }>;
  findRun(ownerId: string, runId: string): Promise<OsirisRunRecord | null>;
  insertObservation(record: { ownerId: string; runId: string; provider: string; model: string;
    observedAt: number; decision: CoordinatorDecision }): Promise<'inserted' | 'replayed'>;
}

export interface OsirisRunReceipt {
  version: 'midas.osiris-runtime/1'; runId: string; status: 'inserted' | 'replayed';
  inputKind: 'synthetic'; inputSha256: string; connectionState: OsirisRunRecord['connectionState'];
  action: 'HOLD' | 'REVIEW'; orderIntentCount: 0; executable: false;
}

const ID = /^[A-Za-z0-9._:/-]{1,128}$/;
const fixtureOnly = (batch: OsirisHistoryBatchInput) => batch.signals.length > 0 && batch.signals.every(signal =>
  signal.record.metadata.fixture === 'SYNTHETIC_TEST_FIXTURE');

function canonicalInputSha256(batch: OsirisHistoryBatchInput): string {
  const digests = batch.signals.map(signal => signal.digest).sort();
  return createHash('sha256').update(JSON.stringify({ contract: batch.contract, asOf: batch.asOf, digests })).digest('hex');
}

export async function persistOsirisHistoryRun(input: {
  ownerId: string; pair: string; batch: OsirisHistoryBatchInput;
}, repository: OsirisRuntimeRepository): Promise<OsirisRunReceipt> {
  if (!ID.test(input.ownerId) || !/^[A-Za-z0-9._:/-]{1,64}$/.test(input.pair)) throw new Error('INVALID_OSIRIS_RUNTIME_IDENTITY');
  if (!fixtureOnly(input.batch)) throw new Error('BLOCKED_RETENTION_CONTRACT');
  const bridge = adaptOsirisHistoryForMidas(input.batch);
  const marketAsOf = Date.parse(bridge.asOf);
  const connectionState = bridge.evidence.length === 0 ? 'unavailable' : bridge.decision.action === 'REVIEW' ? 'connected' : 'degraded';
  const result = await repository.insertRun({
    ownerId: input.ownerId, pair: input.pair, inputSha256: canonicalInputSha256(input.batch),
    inputKind: 'synthetic', marketAsOf, bridgeAsOf: marketAsOf, observedAt: Date.now(), connectionState,
    errorCode: connectionState === 'unavailable' ? 'NO_HISTORY_AT_CUTOFF' : null, bridge,
  });
  return Object.freeze({ version: 'midas.osiris-runtime/1', runId: result.run.id, status: result.status,
    inputKind: 'synthetic', inputSha256: result.run.inputSha256, connectionState: result.run.connectionState,
    action: result.run.bridge.decision.action, orderIntentCount: 0, executable: false });
}

function assertFailClosedDecision(decision: CoordinatorDecision, pair: string): void {
  if (!decision || decision.action !== 'hold' || decision.pair !== pair || decision.approved_by_shield !== false
    || decision.position_size_pct !== 0 || decision.entry_price !== 0 || decision.stop_loss !== 0
    || decision.take_profit !== 0) throw new Error('DECISION_NOT_FAIL_CLOSED');
}

export async function persistModeObservation(input: {
  ownerId: string; runId: string; provider: string; model: string;
  observedAt: number; decision: CoordinatorDecision;
}, repository: OsirisRuntimeRepository): Promise<'inserted' | 'replayed'> {
  if (![input.ownerId, input.runId, input.provider, input.model].every(value => ID.test(value))
    || !Number.isFinite(input.observedAt)) throw new Error('INVALID_MODE_OBSERVATION');
  const run = await repository.findRun(input.ownerId, input.runId);
  if (!run) throw new Error('OWNER_BOUND_RUN_NOT_FOUND');
  if (input.observedAt < run.marketAsOf || input.observedAt > Date.now()) throw new Error('INVALID_OBSERVATION_TIME');
  assertFailClosedDecision(input.decision, run.pair);
  return repository.insertObservation({ ...input, decision: structuredClone(input.decision) });
}
