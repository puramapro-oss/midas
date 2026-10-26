import { resolveLiveExecutionAuthority } from './authority';
import { assertLiveRisk } from './risk';
import { resolveProviderRiskLimits } from './risk-config';
import { accountLedgerKey, assertAccountBindings } from './account-scope';
import { demoAccountRejection, type DemoAccountAuthorization } from './account-demo-authorization';
import type { ExecutionResult, LiveExecutionAdapter, LiveExecutionIntent, LiveExecutionLedger,
  LiveExecutionRecord, ProviderReceipt, RiskContext } from './types';

function completeFinalReceipt(receipt: ProviderReceipt, requestedQuantity: number): boolean {
  if (!receipt.providerOrderId || receipt.clientOrderId.length < 8 || !Number.isFinite(receipt.observedAt)) return false;
  if (receipt.status === 'filled') return Number.isFinite(receipt.filledQuantity) &&
    Math.abs((receipt.filledQuantity ?? 0) - requestedQuantity) <= Math.max(requestedQuantity * 1e-9, 1e-12) &&
    Number.isFinite(receipt.averagePrice) && (receipt.averagePrice ?? 0) > 0 && Number.isFinite(receipt.fees) && (receipt.fees ?? -1) >= 0;
  if (receipt.status !== 'rejected' && receipt.status !== 'canceled') return false;
  // A terminal status alone cannot establish the exposure left by a racing fill.
  const filled = receipt.filledQuantity;
  return typeof filled === 'number' && Number.isFinite(filled) && filled >= 0 && filled <= requestedQuantity &&
    (receipt.fees === undefined || (Number.isFinite(receipt.fees) && receipt.fees >= 0)) &&
    (filled === 0 || (Number.isFinite(receipt.averagePrice) && (receipt.averagePrice ?? 0) > 0 &&
      Number.isFinite(receipt.fees) && (receipt.fees ?? -1) >= 0));
}

function validObservedFill(receipt: ProviderReceipt, requestedQuantity: number): boolean {
  if (receipt.filledQuantity === undefined || receipt.filledQuantity === 0) return true;
  const quantityMatches = Math.abs(receipt.filledQuantity - requestedQuantity) <= Math.max(requestedQuantity * 1e-9, 1e-12);
  return (receipt.status !== 'filled' || quantityMatches) && Number.isFinite(receipt.filledQuantity) && receipt.filledQuantity > 0 &&
    receipt.filledQuantity <= requestedQuantity && Number.isFinite(receipt.averagePrice) &&
    (receipt.averagePrice ?? 0) > 0 && Number.isFinite(receipt.fees) && (receipt.fees ?? -1) >= 0;
}

export async function persistObservation(ledger: LiveExecutionLedger, key: string, receipt: ProviderReceipt,
  requestedQuantity: number, previous?: LiveExecutionRecord): Promise<ExecutionResult> {
  // Untrusted observations must never replace the last known order identity or
  // cumulative fill: subsequent recovery must still query the original order.
  const expectedId = previous?.providerOrderId ?? previous?.receipt?.providerOrderId;
  const expectedPositionId = previous?.receipt?.providerPositionId;
  let integrityFailure: string | undefined;
  if (previous && (!expectedId || receipt.providerOrderId !== expectedId)) {
    integrityFailure = 'PROVIDER_ORDER_MISMATCH';
  } else if (previous?.intent.provider === 'metaapi' && expectedPositionId &&
      receipt.providerPositionId !== expectedPositionId) {
    // An order's identity does not authorize replacing its known position.
    // Retain the last trusted receipt for subsequent reconciliation/closure.
    integrityFailure = 'PROVIDER_POSITION_MISMATCH';
  } else if (!receipt.providerOrderId || typeof receipt.clientOrderId !== 'string' ||
      receipt.clientOrderId.length < 8 || !Number.isFinite(receipt.observedAt)) {
    integrityFailure = 'INVALID_PROVIDER_RECEIPT';
  } else if (previous?.receipt && (['filledQuantity', 'fees'] as const).some(field => {
    const known = previous.receipt?.[field];
    const observed = receipt[field];
    return typeof known === 'number' && Number.isFinite(known) && known > 0 &&
      (typeof observed !== 'number' || !Number.isFinite(observed) || observed < known);
  })) integrityFailure = 'PROVIDER_FILL_REGRESSED';
  if (integrityFailure) {
    await ledger.mark(key, 'unknown');
    return { state: 'unknown', replayed: false, reason: integrityFailure };
  }
  if (!validObservedFill(receipt, requestedQuantity)) {
    // On first acknowledgement retain only the identity needed for recovery.
    // Never install an invalid cumulative quantity as the next trusted baseline.
    const identity: ProviderReceipt = { providerOrderId: receipt.providerOrderId, clientOrderId: receipt.clientOrderId,
      status: 'unknown', observedAt: receipt.observedAt };
    if (previous) await ledger.mark(key, 'unknown');
    else await ledger.mark(key, 'unknown', identity);
    return { state: 'unknown', receipt: previous?.receipt ?? identity, replayed: false, reason: 'INVALID_PROVIDER_FILL' };
  }
  if (completeFinalReceipt(receipt, requestedQuantity)) {
    const state = receipt.status === 'filled' ? 'confirmed' : receipt.status === 'rejected' ? 'rejected' : 'canceled';
    await ledger.mark(key, state, receipt);
    return { state, receipt, replayed: false };
  }
  await ledger.mark(key, receipt.status === 'submitted' || receipt.status === 'open' || receipt.status === 'partially_filled'
    ? 'submitted' : 'unknown', receipt);
  return { state: receipt.status === 'submitted' || receipt.status === 'open' || receipt.status === 'partially_filled'
    ? 'submitted' : 'unknown', receipt, replayed: false };
}

async function reconcileOnly(record: LiveExecutionRecord, durableKey: string, ledger: LiveExecutionLedger,
  adapter: LiveExecutionAdapter): Promise<ExecutionResult> {
  try {
    const result = await persistObservation(ledger, durableKey, await adapter.reconcile(record), record.intent.quantity, record);
    return { ...result, replayed: true };
  } catch {
    await ledger.mark(durableKey, 'unknown');
    return { state: 'unknown', replayed: true, reason: 'RECONCILIATION_UNAVAILABLE' };
  }
}

export async function executeLiveIntent(input: {
  intent: LiveExecutionIntent;
  risk: RiskContext;
  ledger: LiveExecutionLedger;
  adapter: LiveExecutionAdapter;
  environment: Readonly<Record<string, string | undefined>>;
}): Promise<ExecutionResult> {
  const authority = resolveLiveExecutionAuthority(input.environment);
  if (!authority.allowed) return { state: 'rejected', replayed: false, reason: authority.reason };
  if (input.intent.accountScope?.environment === 'demo') {
    return { state: 'rejected', replayed: false, reason: 'DEMO_REQUIRES_SEPARATE_AUTHORIZATION' };
  }
  const providerLimits = resolveProviderRiskLimits(input.intent.provider, input.environment);
  if (!providerLimits.configured) {
    return { state: 'rejected', replayed: false, reason: 'RISK_LIMITS_NOT_CONFIGURED' };
  }
  const effectiveLimits = Object.fromEntries(
    Object.entries(input.risk.limits).map(([name, value]) => [
      name,
      Math.min(value, providerLimits.limits[name as keyof typeof providerLimits.limits]),
    ]),
  ) as RiskContext['limits'];
  const effectiveRisk: RiskContext = { ...input.risk, limits: effectiveLimits };
  return executeRiskCheckedIntent({ ...input, risk: effectiveRisk });
}

/** Internal shared kernel. Public entrypoints must first resolve their own authority. */
async function executeRiskCheckedIntent(input: {
  intent: LiveExecutionIntent; risk: RiskContext; ledger: LiveExecutionLedger; adapter: LiveExecutionAdapter;
}): Promise<ExecutionResult> {
  try { assertAccountBindings(input.intent, input.risk, input.ledger, input.adapter); }
  catch (error) { return { state: 'rejected', replayed: false, reason: error instanceof Error ? error.message : 'INVALID_ACCOUNT_SCOPE' }; }
  const effectiveRisk = input.risk;
  try { assertLiveRisk(input.intent, effectiveRisk); } catch (error) {
    return { state: 'rejected', replayed: false, reason: error instanceof Error ? error.message : 'RISK_REJECTED' };
  }

  const durableKey = accountLedgerKey(input.intent);
  let prepared;
  try { prepared = await input.ledger.prepare(durableKey, input.intent); } catch {
    return { state: 'unknown', replayed: false, reason: 'DURABLE_LEDGER_UNAVAILABLE' };
  }
  if (!prepared.inserted) {
    if (prepared.record.state === 'confirmed' || prepared.record.state === 'rejected' || prepared.record.state === 'canceled') {
      return { state: prepared.record.state, receipt: prepared.record.receipt, replayed: true };
    }
    return reconcileOnly(prepared.record, durableKey, input.ledger, input.adapter);
  }

  try {
    const receipt = await input.adapter.submit(input.intent);
    const submitted = await persistObservation(input.ledger, durableKey, receipt, input.intent.quantity);
    if (submitted.state === 'confirmed' || submitted.state === 'rejected' || submitted.state === 'canceled') return submitted;
    const observed = submitted.receipt ?? receipt;
    return reconcileOnly({ ...prepared.record, state: submitted.state, receipt: observed, providerOrderId: observed.providerOrderId },
      durableKey, input.ledger, input.adapter);
  } catch {
    await input.ledger.mark(durableKey, 'unknown').catch(() => undefined);
    return { state: 'unknown', replayed: false, reason: 'SUBMISSION_OUTCOME_UNKNOWN' };
  }
}

/** Separate server-only demo authority; never impersonates a live release ACK. */
export async function executeAccountDemoIntent(input: {
  intent: LiveExecutionIntent; risk: RiskContext; ledger: LiveExecutionLedger; adapter: LiveExecutionAdapter;
  authorization: DemoAccountAuthorization; ceilings: RiskContext['limits'];
  environment: Readonly<Record<string, string | undefined>>;
}): Promise<ExecutionResult> {
  let reason: string | null;
  try { reason = demoAccountRejection(input); }
  catch { reason = 'INVALID_ACCOUNT_SCOPE'; }
  if (reason) return { state: 'rejected', replayed: false, reason };
  const limits = Object.fromEntries(Object.entries(input.risk.limits).map(([key, value]) =>
    [key, Math.min(value, input.ceilings[key as keyof typeof input.ceilings])])) as RiskContext['limits'];
  return executeRiskCheckedIntent({ ...input, risk: { ...input.risk, limits } });
}
