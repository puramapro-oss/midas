import { createHash } from 'node:crypto';
import type { ExecutionAccountScope, LiveExecutionAdapter, LiveExecutionIntent, LiveExecutionLedger, RiskContext } from './types';

export function accountScopeKey(scope: ExecutionAccountScope): string {
  if (!scope || !['metaapi', 'kraken'].includes(scope.provider) || !['demo', 'real'].includes(scope.environment) ||
      ![scope.ownerId, scope.accountId].every(value => typeof value === 'string' && /^[A-Za-z0-9._-]{1,128}$/.test(value))) {
    throw new Error('INVALID_ACCOUNT_SCOPE');
  }
  return [scope.ownerId, scope.provider, scope.environment, scope.accountId].map(encodeURIComponent).join(':');
}

export function sameAccount(left: ExecutionAccountScope | undefined, right: ExecutionAccountScope | undefined): boolean {
  return !!left && !!right && accountScopeKey(left) === accountScopeKey(right);
}

export function accountLedgerKey(intent: LiveExecutionIntent): string {
  return intent.accountScope ? `${accountScopeKey(intent.accountScope)}:${encodeURIComponent(intent.idempotencyKey)}` :
    [intent.ownerId, intent.provider, intent.idempotencyKey].map(encodeURIComponent).join(':');
}

/** Namespace the broker's short client id as well as the database key. */
export function accountBrokerIntent(intent: LiveExecutionIntent): LiveExecutionIntent {
  if (!intent.accountScope) return intent;
  return { ...intent, idempotencyKey: `MA_${createHash('sha256').update(accountLedgerKey(intent)).digest('hex').slice(0, 24)}` };
}

export function assertAccountBindings(intent: LiveExecutionIntent, risk: RiskContext,
  ledger: LiveExecutionLedger, adapter: LiveExecutionAdapter): void {
  const scope = intent.accountScope;
  if (!scope) {
    if (risk.accountScope || ledger.accountScope || adapter.accountScope) throw new Error('ACCOUNT_SCOPE_REQUIRED');
    return; // Compatibility: the historical real path cannot address a demo journal.
  }
  accountScopeKey(scope);
  if (scope.ownerId !== intent.ownerId || scope.provider !== intent.provider ||
      ![risk.accountScope, ledger.accountScope, adapter.accountScope].every(other => sameAccount(scope, other))) {
    throw new Error('EXECUTION_ACCOUNT_MISMATCH');
  }
}
