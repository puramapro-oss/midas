import { sameAccount } from './account-scope';
import type { ExecutionAccountScope, LiveExecutionIntent, RiskContext } from './types';

/** Loaded from the isolated server journal, never from a client payload. */
export interface DemoAccountAuthorization {
  reference: string;
  accountScope: ExecutionAccountScope;
  issuedAt: number;
  expiresAt: number;
  maxOpeningOrders: 1;
  maxVolume: number;
}

export function demoAccountRejection(input: {
  intent: LiveExecutionIntent; risk: RiskContext; authorization: DemoAccountAuthorization;
  ceilings: RiskContext['limits']; environment: Readonly<Record<string, string | undefined>>;
}): string | null {
  const { intent, authorization: ack, environment, risk } = input;
  if (environment.LIVE_TRADING_ENABLED !== 'false' || environment.NIYAMA_LIVE_EXECUTION !== 'DENIED' ||
      environment.MIDAS_D2_DECISION !== 'A') return 'PRODUCTION_GUARDS_REQUIRED';
  if (!intent.accountScope || intent.accountScope.environment !== 'demo' || intent.provider !== 'metaapi') return 'MT5_DEMO_SCOPE_REQUIRED';
  if (!ack || !sameAccount(intent.accountScope, ack.accountScope) || !/^[A-Za-z0-9._:/-]{8,128}$/.test(ack.reference) ||
      !Number.isFinite(ack.issuedAt) || !Number.isFinite(ack.expiresAt) ||
      !Number.isFinite(risk.now) || ack.issuedAt > risk.now || ack.expiresAt <= risk.now || ack.expiresAt - ack.issuedAt > 60 * 60 * 1000 ||
      ack.maxOpeningOrders !== 1 || !Number.isFinite(ack.maxVolume) || ack.maxVolume <= 0 || intent.quantity > ack.maxVolume) {
    return 'DEMO_EXECUTION_NOT_AUTHORIZED';
  }
  if (Object.values(input.ceilings).length !== 8 || Object.values(input.ceilings).some(value => !Number.isFinite(value) || value <= 0) ||
      !Number.isSafeInteger(input.ceilings.maxOpenPositions)) return 'DEMO_CEILINGS_REQUIRED';
  return null;
}
