import { z } from 'zod';
import { krakenSubmissionRefusal } from './adapters';
import { resolveLiveExecutionAuthority } from './authority';
import { hasLiveEntitlement } from './entitlement';
import { isMetaApiIntentSymbol } from './metaapi-symbol';
import type { ExecutionResult, LiveExecutionAdapter, LiveExecutionLedger, RiskContext } from './types';

export const liveIntentSchema = z.object({
  idempotencyKey: z.string().trim().min(8).max(128).regex(/^[A-Za-z0-9._:-]+$/),
  provider: z.enum(['kraken', 'metaapi']),
  symbol: z.string().trim().min(1).max(32),
  side: z.enum(['buy', 'sell']), type: z.enum(['market', 'limit']),
  quantity: z.number().finite().positive(), leverage: z.number().finite().positive().optional(),
  limitPrice: z.number().finite().positive().optional(), stopLoss: z.number().finite().nonnegative(),
  takeProfit: z.number().finite().nonnegative(), expectedPrice: z.number().finite().positive(),
  operation: z.enum(['open', 'close']).default('open'), closeMode: z.enum(['full', 'partial']).optional(),
  providerPositionId: z.string().trim().min(1).max(128).regex(/^[A-Za-z0-9._:-]+$/).optional(),
}).strict().superRefine((value, context) => {
  const symbolValid = value.provider === 'metaapi' ? isMetaApiIntentSymbol(value.symbol) :
    value.symbol.length >= 3 && /^[A-Z0-9._:/-]+$/.test(value.symbol);
  if (!symbolValid) context.addIssue({ code: 'custom', path: ['symbol'], message: 'invalid provider symbol' });
  if (value.type === 'limit' && value.limitPrice === undefined) context.addIssue({ code: 'custom', path: ['limitPrice'], message: 'required' });
  if (value.operation === 'open' && (value.stopLoss <= 0 || value.takeProfit <= 0)) {
    context.addIssue({ code: 'custom', path: ['stopLoss'], message: 'protections required' });
  }
  if (value.operation === 'close' && value.provider === 'metaapi' && !value.providerPositionId) {
    context.addIssue({ code: 'custom', path: ['providerPositionId'], message: 'required' });
  }
});

export type LiveIntentRequest = z.input<typeof liveIntentSchema>;

export type LiveAdmission = {
  ownerId: string;
  credentialOwnerId: string;
  credentialSource?: 'system' | 'user';
  provider: 'kraken' | 'metaapi';
  authorizationStatus: 'approved' | 'pending' | 'revoked';
  consentVersion: string;
  subscriptionActive: boolean;
  legalAccepted: boolean;
  connectionState: 'verified_live' | 'verified_read_only' | 'unavailable';
  permissions: string[];
  risk: RiskContext;
  ledger: LiveExecutionLedger;
  adapter: LiveExecutionAdapter;
  brokerConnectionId?: string | null;
  beforeDispatch?: () => Promise<boolean>;
  close?: () => Promise<void>;
};

function rejected(reason: string): ExecutionResult { return { state: 'rejected', replayed: false, reason }; }

export function liveAdmissionRejection(admission: LiveAdmission, ownerId: string, provider: 'kraken' | 'metaapi',
  environment: Readonly<Record<string, string | undefined>>): string | null {
  if (admission.ownerId !== ownerId || admission.credentialOwnerId !== ownerId) return 'OWNER_ISOLATION_FAILED';
  if (admission.provider !== provider || admission.risk.credentialProvider !== provider) return 'PROVIDER_ISOLATION_FAILED';
  if (admission.authorizationStatus !== 'approved') return 'USER_LIVE_CONSENT_NOT_APPROVED';
  if (!environment.MIDAS_LIVE_CONSENT_VERSION || admission.consentVersion !== environment.MIDAS_LIVE_CONSENT_VERSION) return 'LIVE_CONSENT_VERSION_MISMATCH';
  if (!hasLiveEntitlement(admission, environment)) return admission.credentialSource === 'system' ?
    'SYSTEM_OWNER_MISMATCH' : 'ACTIVE_SUBSCRIPTION_REQUIRED';
  if (!admission.legalAccepted) return 'LEGAL_ACCEPTANCE_REQUIRED';
  if (admission.connectionState !== 'verified_live') return 'LIVE_CONNECTION_NOT_VERIFIED';
  const permissions = new Set(admission.permissions);
  if (!permissions.has('read') || !permissions.has('trade') || permissions.has('funding') || permissions.has('withdraw')) {
    return 'UNSAFE_PROVIDER_PERMISSIONS';
  }
  return null;
}

export async function executeAuthorizedLiveIntent(input: {
  // Retain the call shape used by historical audits. Refusals require no admission.
  ownerId?: string;
  dependencies?: { loadAdmission(ownerId: string, request: z.output<typeof liveIntentSchema>): Promise<LiveAdmission> };
  request: unknown;
  environment: Readonly<Record<string, string | undefined>>;
}): Promise<ExecutionResult> {
  const authority = resolveLiveExecutionAuthority(input.environment);
  if (!authority.allowed) return rejected(authority.reason);
  const parsed = liveIntentSchema.safeParse(input.request);
  if (!parsed.success) return rejected('INVALID_LIVE_INTENT');
  if (parsed.data.provider === 'metaapi') return rejected('METAAPI_OPERATIONAL_PATH_RETIRED');
  return rejected(krakenSubmissionRefusal(parsed.data.operation));
}
