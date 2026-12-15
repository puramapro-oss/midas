// Own funds for the one account being traded.
//
// Equity converts with floor. Credit, stop risk and daily loss convert with
// ceil, so a rate cannot inflate capital or shrink a loss. An opening may put
// at most 1% of traded equity minus credit at risk. Daily realized loss and
// the proposed risk share the common 1% ceiling. A legacy book cannot value
// outstanding stop risk, so active books fail closed. Only the durable ledger
// can reserve across transactions and apply the immutable UTC opening balance.
// Vantage MT4 is the MetaApi account: this module does not add its equity again.
//
// Kill switch, permissions, withdrawals, quote age, minimum volume, margin,
// close-reducing and the idempotency ledger stay in their existing owners.
// This module places no order and reads no environment.

import type { FxProof, LiveExecutionIntent, OwnFunds, RiskContext, SiblingAccountBook } from './types.ts';
import {
  ageCap, blankAudit, canonicalMinor, ceilDiv, convertCeil, convertMinor, DAILY_LOSS_CAP_DENOMINATOR,
  DAILY_LOSS_CAP_NUMERATOR, decimalToMinor, exactMinor, GLOBAL_RISK_CAP_DENOMINATOR, GLOBAL_RISK_CAP_NUMERATOR,
  isCurrency, isScale, isTimestamp, MAX_MINOR,
  observationFault, parseFx, parseMinor, POSITION_RISK_CAP_DENOMINATOR, POSITION_RISK_CAP_NUMERATOR,
  PROOF_FAULTS, rational, refuse, sameRate,
} from './reference-capital-units.ts';
import type { Clock, FxAtoms, OwnFundsAudit, OwnFundsDecision, OwnFundsInput } from './reference-capital-units.ts';

export {
  DAILY_LOSS_CAP_DENOMINATOR, DAILY_LOSS_CAP_NUMERATOR, GLOBAL_RISK_CAP_DENOMINATOR, GLOBAL_RISK_CAP_NUMERATOR,
  MAX_OBSERVATION_AGE_MS, OBSERVATION_FUTURE_SKEW_MS,
  POSITION_RISK_CAP_DENOMINATOR, POSITION_RISK_CAP_NUMERATOR,
} from './reference-capital-units.ts';
export type { CapitalRead, DemoCapitalColumns, OwnFundsAudit, OwnFundsDecision, OwnFundsInput } from './reference-capital-units.ts';
export { demoCashOwnFunds, krakenQuoteCashOwnFunds, provenCashOwnFunds, readUsdAccountOwnFunds } from './reference-capital-cash.ts';
export { demoSiblingBooks, liveSiblingBooks, noteDemoSiblingReservation, siblingExposureMajor } from './reference-capital-books.ts';
export type { DemoSiblingSource } from './reference-capital-books.ts';

function fxFor(currency: string, own: OwnFunds, explicit: FxProof | null | undefined, clock: Clock,
  audit: OwnFundsAudit): FxAtoms | null | OwnFundsDecision {
  if (currency === own.currency) {
    if (explicit) return refuse(audit, 'FX_IDENTITY_VIOLATION');
    return null;
  }
  const selected = currency === own.sourceCurrency ? own.fx : explicit ?? null;
  if (currency === own.sourceCurrency && explicit !== undefined && !sameRate(explicit, own.fx)) {
    return refuse(audit, 'INVALID_INPUT');
  }
  if (selected === null) return refuse(audit, 'FX_UNPROVEN');
  const parsed = parseFx(selected, clock);
  if (parsed === null) return refuse(audit, 'FX_UNPROVEN');
  if ('code' in parsed) return refuse(audit, parsed.code);
  if (parsed.base !== currency || parsed.quote !== own.currency) return refuse(audit, 'FX_PAIR_MISMATCH');
  return parsed;
}

export function assessOwnFunds(input: OwnFundsInput): OwnFundsDecision {
  return assessPortfolio(input, { extraReference: BigInt(0), extraLoss: BigInt(0) });
}

type SiblingTotals = { extraReference: bigint; extraLoss: bigint };

function assessPortfolio(input: OwnFundsInput, siblings: SiblingTotals): OwnFundsDecision {
  const own = input.ownFunds;
  const audit = blankAudit('INVALID_INPUT');
  if (!own || typeof own !== 'object' || !isCurrency(own.currency) || !isCurrency(own.sourceCurrency) ||
      !isCurrency(own.priceCurrency) || !isScale(own.scale) || !isTimestamp(input.now) ||
      typeof input.maxDataAgeMs !== 'number' || !Number.isFinite(input.maxDataAgeMs) || input.maxDataAgeMs < 0) {
    return refuse(audit, 'INVALID_INPUT');
  }
  audit.referenceCurrency = own.currency;
  const clock: Clock = { now: input.now, maxAgeMs: ageCap(input.maxDataAgeMs) };
  if (!isTimestamp(own.observedAt)) return refuse(audit, 'INVALID_INPUT');
  const capitalFault = observationFault(own.observedAt, clock, 'REFERENCE_CAPITAL_STALE');
  if (capitalFault) return refuse(audit, capitalFault === 'OBSERVATION_IN_FUTURE' ? capitalFault : 'REFERENCE_CAPITAL_STALE');
  if (own.sourceCurrency === own.currency ? own.fx !== null : own.fx === null) {
    return refuse(audit, own.sourceCurrency === own.currency ? 'FX_IDENTITY_VIOLATION' : 'FX_UNPROVEN');
  }
  if (own.priceCurrency === own.currency ? own.priceFx !== null : own.priceCurrency === own.sourceCurrency && !sameRate(own.priceFx, own.fx)) {
    return refuse(audit, own.priceCurrency === own.currency ? 'FX_IDENTITY_VIOLATION' : 'INVALID_INPUT');
  }
  if (own.priceCurrency !== own.currency && own.priceCurrency !== own.sourceCurrency && own.priceFx === null) {
    return refuse(audit, 'FX_UNPROVEN');
  }

  const capitalFx = fxFor(own.sourceCurrency, own, own.fx, clock, audit);
  if (capitalFx && 'code' in capitalFx) return capitalFx;
  const equity = parseMinor(own.equityMinor);
  const credit = parseMinor(own.creditMinor);
  if (equity === null || credit === null) return refuse(audit, 'INVALID_INPUT');
  const equityRef = convertMinor(equity, own.sourceCurrency, own.currency, capitalFx);
  if ('code' in equityRef) return refuse(audit, equityRef.code);
  const creditRef = convertCeil(credit, own.sourceCurrency, own.currency, capitalFx);
  if ('code' in creditRef) return refuse(audit, creditRef.code);
  if (creditRef.minor > equityRef.minor) return refuse(audit, 'CREDIT_EXCEEDS_EQUITY');
  const referenceMinor = equityRef.minor - creditRef.minor;
  if (referenceMinor <= BigInt(0) || referenceMinor > MAX_MINOR) return refuse(audit, 'REFERENCE_CAPITAL_UNAVAILABLE');
  audit.referenceMinor = referenceMinor.toString();
  audit.capitalChecked = true;
  audit.positionCapMinor = (referenceMinor / POSITION_RISK_CAP_DENOMINATOR).toString();
  const combinedReference = referenceMinor + siblings.extraReference;
  const dailyBudget = combinedReference * DAILY_LOSS_CAP_NUMERATOR;
  const globalCap = combinedReference * GLOBAL_RISK_CAP_NUMERATOR / GLOBAL_RISK_CAP_DENOMINATOR;
  audit.globalCapMinor = globalCap.toString();
  audit.dailyCapMinor = ceilDiv(dailyBudget, DAILY_LOSS_CAP_DENOMINATOR).toString();

  const lossCurrency = input.lossCurrency ?? own.priceCurrency;
  if (!isCurrency(lossCurrency)) return refuse(audit, 'INVALID_INPUT');
  const lossExplicit = input.lossCurrency === undefined ? own.priceFx : input.lossFx === undefined ? null : input.lossFx;
  if (lossCurrency === own.priceCurrency && input.lossFx !== undefined && !sameRate(input.lossFx, own.priceFx)) {
    return refuse(audit, 'INVALID_INPUT');
  }
  const lossFx = fxFor(lossCurrency, own, lossCurrency === own.sourceCurrency ? own.fx : lossExplicit, clock, audit);
  if (lossFx && 'code' in lossFx) return lossFx;
  const loss = parseMinor(input.dailyLossMinor);
  if (loss === null) return refuse(audit, input.dailyLossMinor === undefined || input.dailyLossMinor === null ? 'DAILY_LOSS_UNPROVEN' : 'INVALID_INPUT');
  const lossRef = convertCeil(loss, lossCurrency, own.currency, lossFx);
  if ('code' in lossRef) return refuse(audit, lossRef.code);
  if (lossRef.minor > MAX_MINOR) return refuse(audit, 'INVALID_INPUT');
  const dailyLoss = lossRef.minor + siblings.extraLoss;
  audit.dailyLossMinor = dailyLoss.toString();
  if (dailyLoss * DAILY_LOSS_CAP_DENOMINATOR >= dailyBudget) {
    return refuse(audit, 'DAILY_LOSS_CAP');
  }

  const priceFx = fxFor(own.priceCurrency, own, own.priceFx, clock, audit);
  if (priceFx && 'code' in priceFx) return priceFx;
  const position = parseMinor(input.positionRiskMinor);
  if (position === null) return refuse(audit, 'INVALID_INPUT');
  if (position <= BigInt(0)) return refuse(audit, 'ZERO_POSITION_RISK');
  const positionRef = convertCeil(position, own.priceCurrency, own.currency, priceFx);
  if ('code' in positionRef) return refuse(audit, positionRef.code);
  if (positionRef.minor <= BigInt(0)) return refuse(audit, 'ZERO_POSITION_RISK');
  if (positionRef.minor > MAX_MINOR) return refuse(audit, 'INVALID_INPUT');
  audit.positionRiskMinor = positionRef.minor.toString();
  if (positionRef.minor * POSITION_RISK_CAP_DENOMINATOR > referenceMinor * POSITION_RISK_CAP_NUMERATOR) {
    return refuse(audit, 'POSITION_RISK_CAP');
  }
  const prospectiveRisk = dailyLoss + positionRef.minor;
  audit.prospectiveRiskMinor = prospectiveRisk.toString();
  if (prospectiveRisk > globalCap) {
    return refuse(audit, 'GLOBAL_RISK_CAP');
  }
  audit.code = 'ALLOW';
  return { code: 'ALLOW', audit };
}

function sideDistance(side: 'buy' | 'sell', price: bigint, stop: bigint): bigint | 'wrong' {
  if (side === 'buy') return price < stop ? 'wrong' : price - stop;
  return price > stop ? 'wrong' : stop - price;
}

function provenReferenceMinor(own: OwnFunds, now: number, maxDataAgeMs: number): { minor: bigint } | { code: string } {
  const decision = assessOwnFunds({ now, maxDataAgeMs, ownFunds: own, positionRiskMinor: '1', dailyLossMinor: '0' });
  if (!decision.audit.capitalChecked || decision.audit.referenceMinor == null) return { code: decision.code };
  return { minor: BigInt(decision.audit.referenceMinor) };
}

/**
 * Common daily loss across distinct accounts. Position risk stays on the traded account.
 * An idle account with no proof is omitted: its cash is not invented.
 * A sibling position or loss without proof fails the open.
 */
export function foldSiblingBooks(traded: OwnFunds, siblings: readonly SiblingAccountBook[], now: number,
  maxDataAgeMs: number, tradedKey: string): SiblingTotals | { code: string } {
  const seen = new Set<string>([tradedKey]);
  let extraReference = BigInt(0);
  let extraLoss = BigInt(0);
  for (const sibling of siblings) {
    if (!sibling || (sibling.provider !== 'kraken' && sibling.provider !== 'metaapi') ||
        typeof sibling.accountId !== 'string' || !sibling.accountId.trim() || typeof sibling.hasPosition !== 'boolean' ||
        (sibling.ownFunds && sibling.ownFundsFault) ||
        (!sibling.hasPosition && sibling.exposureMinor != null && sibling.exposureMinor !== '0')) {
      return { code: 'INVALID_INPUT' };
    }
    const key = `${sibling.provider}:${sibling.accountId}`;
    if (seen.has(key)) return { code: 'INVALID_INPUT' };
    seen.add(key);
    if (sibling.hasPosition && canonicalMinor(sibling.exposureMinor) == null) return { code: 'CROSS_ACCOUNT_EXPOSURE_UNPROVEN' };
    if (sibling.dailyLossMinor == null) return { code: 'CROSS_ACCOUNT_LOSS_UNPROVEN' };
    const loss = canonicalMinor(sibling.dailyLossMinor);
    if (loss == null) return { code: 'INVALID_INPUT' };
    const idle = !sibling.hasPosition && loss === BigInt(0);
    if (!sibling.ownFunds) {
      if (idle) continue;
      const fault = sibling.ownFundsFault;
      return { code: fault && PROOF_FAULTS.has(fault) ? fault : 'CROSS_ACCOUNT_CAPITAL_UNPROVEN' };
    }
    if (sibling.ownFunds.currency !== traded.currency || sibling.ownFunds.scale !== traded.scale ||
        sibling.ownFunds.fx !== null || sibling.ownFunds.priceCurrency !== traded.currency) {
      if (idle) continue;
      return { code: 'FX_UNPROVEN' };
    }
    const reference = provenReferenceMinor(sibling.ownFunds, now, maxDataAgeMs);
    if ('code' in reference) {
      if (idle) continue;
      return reference;
    }
    extraReference += reference.minor;
    extraLoss += loss;
  }
  return { extraReference, extraLoss };
}

/** Opening ceiling used by assertLiveRisk. A reducing close never reaches this function. */
export function assertOwnFundsCaps(intent: LiveExecutionIntent, risk: RiskContext): void {
  if ((intent.operation ?? 'open') !== 'open') return;
  if (risk.ownFundsFault) throw new Error(PROOF_FAULTS.has(risk.ownFundsFault) ? risk.ownFundsFault : 'INVALID_INPUT');
  if (!risk.ownFunds) throw new Error('REFERENCE_CAPITAL_UNAVAILABLE');
  if (!Array.isArray(risk.siblingBooks)) throw new Error('CROSS_ACCOUNT_BOOK_UNPROVEN');
  const scale = risk.ownFunds.scale;
  const stop = exactMinor(intent.stopLoss, scale);
  const expected = exactMinor(intent.expectedPrice, scale);
  const reference = exactMinor(risk.referencePrice, scale);
  const prices = [expected, reference];
  if (intent.type === 'limit') prices.push(exactMinor(intent.limitPrice!, scale));
  let distance = BigInt(0);
  for (const price of prices) {
    const candidate = sideDistance(intent.side, price, stop);
    if (candidate === 'wrong') throw new Error('INVALID_PROTECTION_LEVELS');
    if (candidate > distance) distance = candidate;
  }
  if (distance <= BigInt(0)) throw new Error('ZERO_STOP_DISTANCE');
  const quantity = rational(intent.quantity);
  const multiplier = rational(risk.quantityMultiplier);
  const positionRisk = ceilDiv(distance * quantity.num * multiplier.num, quantity.den * multiplier.den);
  const dailyLossMinor = decimalToMinor(risk.dailyLoss, scale, 'ceil').toString();
  const tradedKey = `${intent.provider}:${risk.accountScope?.accountId ?? intent.provider}`;
  const folded = foldSiblingBooks(risk.ownFunds, risk.siblingBooks, risk.now, risk.limits.maxDataAgeMs, tradedKey);
  if ('code' in folded) throw new Error(folded.code);
  const decision = assessPortfolio({
    now: risk.now, maxDataAgeMs: risk.limits.maxDataAgeMs, ownFunds: risk.ownFunds,
    positionRiskMinor: positionRisk.toString(), dailyLossMinor,
  }, folded);
  if (decision.code !== 'ALLOW') throw new Error(decision.code);
  // Notional exposure is not a bound on stop loss, costs or a pending fill.
  if (risk.openPositions !== 0 || risk.currentExposure !== 0 || risk.positionSignedQuantity !== 0 ||
      risk.siblingBooks.some(book => book.hasPosition)) throw new Error('GLOBAL_RISK_UNPROVEN');
}
