// Integer and FX conversion for the one own-funds gate.
// Equity floors. Credit, loss and risk ceil. No order and no environment read.

import type { FxProof, OwnFunds } from './types.ts';

export const POSITION_RISK_CAP_NUMERATOR = BigInt(1);
export const POSITION_RISK_CAP_DENOMINATOR = BigInt(100);
// The prospective portfolio budget remains independent of the realized-loss trigger.
export const GLOBAL_RISK_CAP_NUMERATOR = BigInt(1);
export const GLOBAL_RISK_CAP_DENOMINATOR = BigInt(100);
export const DAILY_LOSS_CAP_NUMERATOR = BigInt(1);
export const DAILY_LOSS_CAP_DENOMINATOR = BigInt(100);
export const MAX_OBSERVATION_AGE_MS = 300_000;
export const OBSERVATION_FUTURE_SKEW_MS = 5_000;

export const MAX_MINOR = BigInt(10) ** BigInt(24);
export const MAX_FX_ATOM = BigInt(10) ** BigInt(18);
export const PROOF_FAULTS = new Set([
  'REFERENCE_CAPITAL_UNAVAILABLE',
  'REFERENCE_CAPITAL_INCOMPLETE',
  'CREDIT_EXCEEDS_EQUITY',
  'FX_UNPROVEN',
  'INVALID_INPUT',
]);

export type Clock = { now: number; maxAgeMs: number };
export type FxAtoms = { base: string; quote: string; numerator: bigint; denominator: bigint; observedAt: number };

export type OwnFundsAudit = {
  code: string;
  referenceCurrency: string | null;
  referenceMinor: string | null;
  positionRiskMinor: string | null;
  dailyLossMinor: string | null;
  positionCapMinor: string | null;
  dailyCapMinor: string | null;
  globalCapMinor: string | null;
  prospectiveRiskMinor: string | null;
  capitalChecked: boolean;
};

export type OwnFundsDecision = { code: string; audit: OwnFundsAudit };

export type OwnFundsInput = {
  now: number;
  maxDataAgeMs: number;
  ownFunds: OwnFunds;
  /** Stop risk in price-currency minor units, before price FX. */
  positionRiskMinor: string;
  /** Daily loss in price-currency minor units, unless lossCurrency is set. Null is unproven. */
  dailyLossMinor: string | null;
  lossCurrency?: string;
  lossFx?: FxProof | null;
};

export type CapitalRead = { ownFunds: OwnFunds } | { fault: string };

export type DemoCapitalColumns = {
  equity_minor?: unknown;
  credit_minor?: unknown;
  capital_currency?: unknown;
  capital_scale?: unknown;
  capital_observed_at?: unknown;
};

export function blankAudit(code: string): OwnFundsAudit {
  return {
    code, referenceCurrency: null, referenceMinor: null, positionRiskMinor: null,
    dailyLossMinor: null, positionCapMinor: null, dailyCapMinor: null,
    globalCapMinor: null, prospectiveRiskMinor: null, capitalChecked: false,
  };
}

export function refuse(audit: OwnFundsAudit, code: string): OwnFundsDecision {
  return { code, audit: { ...audit, code } };
}

export function isCurrency(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Z]{3}$/.test(value);
}

export function isScale(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= 18;
}

export function isTimestamp(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

export function parseMinor(value: unknown): bigint | null {
  if (typeof value !== 'string' || !/^(0|[1-9]\d{0,24})$/.test(value)) return null;
  const minor = BigInt(value);
  return minor <= MAX_MINOR ? minor : null;
}

export function ceilDiv(numerator: bigint, denominator: bigint): bigint {
  return (numerator + denominator - BigInt(1)) / denominator;
}

export function ageCap(maxDataAgeMs: number): number {
  return Math.min(maxDataAgeMs, MAX_OBSERVATION_AGE_MS);
}

export function observationFault(observedAt: number, clock: Clock, staleCode: string): string | null {
  if (observedAt > clock.now + OBSERVATION_FUTURE_SKEW_MS) return 'OBSERVATION_IN_FUTURE';
  if (clock.now - observedAt > clock.maxAgeMs) return staleCode;
  return null;
}

export function parseFx(value: FxProof | null, clock: Clock): FxAtoms | { code: string } | null {
  if (value === null) return null;
  if (!value || typeof value !== 'object' || !isCurrency(value.base) || !isCurrency(value.quote) ||
      !isTimestamp(value.observedAt)) return { code: 'INVALID_INPUT' };
  const numerator = parseMinor(value.numerator);
  const denominator = parseMinor(value.denominator);
  if (numerator === null || denominator === null || numerator <= BigInt(0) || denominator <= BigInt(0) ||
      numerator > MAX_FX_ATOM || denominator > MAX_FX_ATOM) return { code: 'INVALID_INPUT' };
  const fault = observationFault(value.observedAt, clock, 'FX_STALE');
  if (fault) return { code: fault === 'OBSERVATION_IN_FUTURE' ? fault : 'FX_STALE' };
  return { base: value.base, quote: value.quote, numerator, denominator, observedAt: value.observedAt };
}

export function sameRate(left: FxProof | null, right: FxProof | null): boolean {
  if (left === null || right === null) return left === right;
  return left.base === right.base && left.quote === right.quote &&
    left.numerator === right.numerator && left.denominator === right.denominator;
}

export function convertMinor(amount: bigint, from: string, to: string, fx: FxAtoms | null): { minor: bigint } | { code: string } {
  if (from === to) {
    if (fx !== null) return { code: 'FX_IDENTITY_VIOLATION' };
    return { minor: amount };
  }
  if (fx === null) return { code: 'FX_UNPROVEN' };
  if (fx.base !== from || fx.quote !== to) return { code: 'FX_PAIR_MISMATCH' };
  const product = amount * fx.numerator;
  return { minor: product / fx.denominator };
}

export function convertCeil(amount: bigint, from: string, to: string, fx: FxAtoms | null): { minor: bigint } | { code: string } {
  if (from === to) return convertMinor(amount, from, to, fx);
  if (fx === null) return { code: 'FX_UNPROVEN' };
  if (fx.base !== from || fx.quote !== to) return { code: 'FX_PAIR_MISMATCH' };
  return { minor: ceilDiv(amount * fx.numerator, fx.denominator) };
}

export function decimalToMinor(amount: number, scale: number, mode: 'floor' | 'ceil' | 'exact'): bigint {
  if (!Number.isFinite(amount) || amount < 0 || !isScale(scale)) throw new Error('INVALID_INPUT');
  const raw = Object.is(amount, -0) ? '0' : amount.toString();
  if (!/^\d+(\.\d+)?$/.test(raw)) throw new Error('INVALID_INPUT');
  const [whole, frac = ''] = raw.split('.');
  if (whole.length > 24) throw new Error('INVALID_INPUT');
  const factor = BigInt(10) ** BigInt(scale);
  const head = (frac.slice(0, scale) || '').padEnd(scale, '0');
  let minor = BigInt(whole) * factor + (head ? BigInt(head) : BigInt(0));
  const rest = frac.slice(scale);
  if (/[1-9]/.test(rest)) {
    if (mode === 'exact') throw new Error('INVALID_INPUT');
    if (mode === 'ceil') minor += BigInt(1);
  }
  if (minor > MAX_MINOR) throw new Error('INVALID_INPUT');
  return minor;
}

export function rational(amount: number): { num: bigint; den: bigint } {
  if (!Number.isFinite(amount) || amount <= 0) throw new Error('INVALID_INPUT');
  const raw = amount.toString();
  if (!/^\d+(\.\d+)?$/.test(raw)) throw new Error('INVALID_INPUT');
  const [whole, frac = ''] = raw.split('.');
  const den = BigInt(10) ** BigInt(frac.length);
  const num = BigInt(whole) * den + (frac ? BigInt(frac) : BigInt(0));
  if (num <= BigInt(0) || num > MAX_MINOR) throw new Error('INVALID_INPUT');
  return { num, den };
}

export function exactMinor(amount: number, scale: number): bigint {
  const minor = decimalToMinor(amount, scale, 'exact');
  if (minor <= BigInt(0)) throw new Error('INVALID_INPUT');
  return minor;
}

export function canonicalMinor(value: string | null): bigint | null {
  return parseMinor(value);
}
