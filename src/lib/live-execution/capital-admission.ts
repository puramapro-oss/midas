/** Unwired, inert proposal. T01 must align these local contracts before integration.
 * Caller assertions are qualification inputs, never financial authority. No FX is inferred. */
export type CapitalAccountIdentity = Readonly<{
  provider: 'capital'; ownerId: string; accountId: string; environment: 'demo' | 'live';
  currency: string; currencyDigits: number; verified: true; evidenceRef: string; observedAt: number;
}>;
export type CapitalMoney = Readonly<{
  minor: number; unit: 'minor-account-currency'; currency: string;
  currencyDigits: number; contractRef: string;
}>;
export type CapitalRiskPolicy = Readonly<{
  provider: 'capital'; version: string; maxAgeMs: number; maxSpreadBps: number;
  maxNotional: CapitalMoney; maxLoss: CapitalMoney; remainingDailyLoss: CapitalMoney;
  minimumFreeMargin: CapitalMoney;
}>;
export type CapitalDurableDispatchPermit = Readonly<{
  state: 'persisted'; provider: 'capital'; accountId: string; ownerId: string;
  environment: 'demo' | 'live'; intentId: string; ledgerRef: string; fencingToken: string;
  expiresAt: number; uncertain: false; committed: true; winner: true;
  operation: 'openPosition' | 'placeWorkingOrder'; target: string;
  idempotencyKey: string; requestFingerprint: string;
}>;
export type CapitalQualificationInput = Readonly<{
  identity: CapitalAccountIdentity; expectedIdentity: CapitalAccountIdentity;
  policy: CapitalRiskPolicy; permit: CapitalDurableDispatchPermit;
  now: number; observedAt: number; bid: number; ask: number;
  operation: 'openPosition' | 'placeWorkingOrder'; idempotencyKey: string; requestFingerprint: string;
  tradingAllowed: true; investorMode: false; intentId: string; epic: string;
  size: number; minSize: number; maxSize: number; sizeStep: number;
  notional: CapitalMoney; stressedLoss: CapitalMoney;
  freeMargin: CapitalMoney; requiredMargin: CapitalMoney;
}>;
export type CapitalInertAdmission = Readonly<{
  qualificationOnly: true; financialAuthority: false; provider: 'capital';
  ownerId: string; accountId: string; environment: 'demo' | 'live';
  intentId: string; epic: string; size: number; observedAt: number;
  ledgerRef: string; fencingToken: string; policyVersion: string;
}>;
const text = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_.:-]{1,160}$/.test(v);
const positive = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;
function identity(value: CapitalAccountIdentity) {
  if (!value || value.provider !== 'capital' || value.verified !== true ||
      !text(value.ownerId) || !text(value.accountId) || !text(value.evidenceRef) ||
      !['demo', 'live'].includes(value.environment) || !/^[A-Z]{3}$/.test(value.currency) ||
      !Number.isInteger(value.currencyDigits) || value.currencyDigits < 0 || value.currencyDigits > 8) {
    throw new Error('CAPITAL_IDENTITY_UNPROVEN');
  }
}
function money(value: CapitalMoney, account: CapitalAccountIdentity): number {
  if (!value || value.unit !== 'minor-account-currency' || !text(value.contractRef) ||
      value.currency !== account.currency || value.currencyDigits !== account.currencyDigits ||
      !Number.isSafeInteger(value.minor) || value.minor < 0) throw new Error('CAPITAL_MONEY_UNPROVEN');
  return value.minor;
}
function onGrid(value: number, step: number): boolean {
  // Reject values whose grid cannot be represented exactly at a safe decimal scale.
  const values = [value, step].map(n => n.toString());
  if (values.some(n => /e/i.test(n))) return false;
  const digits = Math.max(...values.map(n => (n.split('.')[1] ?? '').length));
  const scale = 10 ** digits;
  const integers = values.map(n => Number(n.replace('.', '')) * 10 ** (digits - (n.split('.')[1] ?? '').length));
  return Number.isSafeInteger(scale) && integers.every(Number.isSafeInteger) && integers[1] > 0 &&
    integers[0] % integers[1] === 0;
}
export function qualifyCapitalInertAdmission(input: CapitalQualificationInput): CapitalInertAdmission {
  if (!input) throw new Error('CAPITAL_QUALIFICATION_REQUIRED');
  const { identity: account, expectedIdentity: expected, policy, permit } = input;
  identity(account); identity(expected);
  if (['ownerId', 'accountId', 'environment', 'currency', 'currencyDigits'].some(key =>
    account[key as keyof CapitalAccountIdentity] !== expected[key as keyof CapitalAccountIdentity])) {
    throw new Error('CAPITAL_ACCOUNT_MISMATCH');
  }
  if (!policy || policy.provider !== 'capital' || !text(policy.version) ||
      !positive(policy.maxAgeMs) || !positive(policy.maxSpreadBps)) throw new Error('CAPITAL_POLICY_REQUIRED');
  if (!permit || permit.state !== 'persisted' || permit.provider !== 'capital' || permit.uncertain !== false ||
      permit.committed !== true || permit.winner !== true ||
      !['openPosition', 'placeWorkingOrder'].includes(input.operation) || permit.operation !== input.operation ||
      permit.target !== input.epic || !text(input.idempotencyKey) || permit.idempotencyKey !== input.idempotencyKey ||
      !/^[a-f0-9]{64}$/.test(input.requestFingerprint) || permit.requestFingerprint !== input.requestFingerprint ||
      permit.ownerId !== account.ownerId || permit.accountId !== account.accountId ||
      permit.environment !== account.environment || permit.intentId !== input.intentId ||
      !text(input.intentId) || !text(permit.ledgerRef) || !text(permit.fencingToken) ||
      !Number.isFinite(input.now) || input.now < 0 || !Number.isFinite(permit.expiresAt) || permit.expiresAt <= input.now) {
    throw new Error('CAPITAL_DURABLE_PERMIT_UNPROVEN');
  }
  if (![account.observedAt, expected.observedAt].every(time => Number.isFinite(time) && time >= 0 && time <= input.now && input.now - time <= policy.maxAgeMs)) {
    throw new Error('CAPITAL_IDENTITY_STALE');
  }
  if (!Number.isFinite(input.observedAt) || input.observedAt < 0 || input.observedAt > input.now ||
      input.now - input.observedAt > policy.maxAgeMs) throw new Error('CAPITAL_MARKET_STALE');
  if (input.tradingAllowed !== true || input.investorMode !== false) throw new Error('CAPITAL_PERMISSION_DENIED');
  if (!positive(input.bid) || !positive(input.ask) || input.ask < input.bid ||
      (input.ask - input.bid) / input.bid * 10000 > policy.maxSpreadBps) throw new Error('CAPITAL_SPREAD_INVALID');
  if (!text(input.epic) || !positive(input.size) || !positive(input.minSize) || !positive(input.maxSize) ||
      !positive(input.sizeStep) || input.minSize > input.maxSize || input.size < input.minSize ||
      input.size > input.maxSize || !onGrid(input.size, input.sizeStep)) throw new Error('CAPITAL_VOLUME_INVALID');
  const notional = money(input.notional, account), loss = money(input.stressedLoss, account);
  const maxNotional = money(policy.maxNotional, account), maxLoss = money(policy.maxLoss, account);
  const daily = money(policy.remainingDailyLoss, account), reserve = money(policy.minimumFreeMargin, account);
  const free = money(input.freeMargin, account), required = money(input.requiredMargin, account);
  if (notional <= 0 || loss <= 0 || maxNotional <= 0 || maxLoss <= 0 || daily <= 0 ||
      notional > maxNotional || loss > maxLoss || loss > daily) throw new Error('CAPITAL_RISK_LIMIT_EXCEEDED');
  if (free <= required || free - required <= reserve) throw new Error('CAPITAL_MARGIN_INSUFFICIENT');
  return Object.freeze({ qualificationOnly: true, financialAuthority: false, provider: 'capital',
    ownerId: account.ownerId, accountId: account.accountId, environment: account.environment,
    intentId: input.intentId, epic: input.epic, size: input.size, observedAt: input.observedAt,
    ledgerRef: permit.ledgerRef, fencingToken: permit.fencingToken, policyVersion: policy.version });
}
