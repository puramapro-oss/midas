import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  assessOwnFunds,
  demoCashOwnFunds,
  krakenQuoteCashOwnFunds,
  provenCashOwnFunds,
  readUsdAccountOwnFunds,
  type OwnFundsDecision,
  type OwnFundsInput,
} from './reference-capital-gate.ts';
import { assertMtAccount } from '../data/mt-read-contract.ts';
import type { FxProof, OwnFunds } from './types.ts';

const NOW = 1_700_000_000_000;

function fx(base: string, quote: string, numerator: string, denominator: string): FxProof {
  return { base, quote, numerator, denominator, observedAt: NOW };
}

function cash(equityMinor: string, creditMinor = '0'): OwnFunds {
  return provenCashOwnFunds(NOW, equityMinor, creditMinor);
}

function baseline(): OwnFundsInput {
  return {
    now: NOW,
    maxDataAgeMs: 60_000,
    ownFunds: cash('1000000'),
    positionRiskMinor: '10000',
    dailyLossMinor: '0',
  };
}

function assess(patch: Partial<OwnFundsInput> & { ownFunds?: OwnFunds } = {}): OwnFundsDecision {
  return assessOwnFunds({ ...baseline(), ...patch });
}

function faultCode(read: { fault: string } | { ownFunds: OwnFunds } | undefined): string | undefined {
  return read !== undefined && 'fault' in read ? read.fault : undefined;
}

test('allows stop risk equal to 1% of one account equity minus credit', () => {
  const decision = assess();
  assert.equal(decision.code, 'ALLOW');
  assert.equal(decision.audit.referenceMinor, '1000000');
  assert.equal(decision.audit.positionRiskMinor, '10000');
  assert.equal(decision.audit.positionCapMinor, '10000');
  assert.equal(decision.audit.dailyCapMinor, '10000');
  assert.equal(decision.audit.capitalChecked, true);
  assert.deepEqual(assess(), decision);
});

test('refuses one minor unit above the 1% position cap', () => {
  const decision = assess({ positionRiskMinor: '10010' });
  assert.equal(decision.code, 'POSITION_RISK_CAP');
  assert.equal(decision.audit.positionRiskMinor, '10010');
});

test('credit is excluded from reference capital', () => {
  const decision = assess({ ownFunds: cash('1000000', '900000'), positionRiskMinor: '10000' });
  assert.equal(decision.code, 'POSITION_RISK_CAP');
  assert.equal(decision.audit.referenceMinor, '100000');
  assert.equal(decision.audit.positionCapMinor, '1000');
});

test('refuses credit above equity and a zero own-funds balance', () => {
  assert.equal(faultCode(readUsdAccountOwnFunds(1, 1.01, NOW)), 'CREDIT_EXCEEDS_EQUITY');
  assert.equal(faultCode(readUsdAccountOwnFunds(1, 1, NOW)), 'REFERENCE_CAPITAL_UNAVAILABLE');
  assert.equal(assess({ ownFunds: cash('100', '100') }).code, 'REFERENCE_CAPITAL_UNAVAILABLE');
});

test('daily loss blocks at exactly 1% and a missing or negative loss stays unproven', () => {
  assert.equal(assess({ dailyLossMinor: '10000' }).code, 'DAILY_LOSS_CAP');
  assert.equal(assess({ dailyLossMinor: '9999', positionRiskMinor: '1' }).code, 'ALLOW');
  assert.equal(assess({ dailyLossMinor: '9999', positionRiskMinor: '2' }).code, 'GLOBAL_RISK_CAP');
  assert.equal(assess({ dailyLossMinor: null }).code, 'DAILY_LOSS_UNPROVEN');
  assert.equal(assess({ dailyLossMinor: '-1' }).code, 'INVALID_INPUT');
});

test('the prospective cap compares exact fractions after conservative FX rounding', () => {
  const limits = {
    ownFunds: cash('199'), dailyLossMinor: '1', positionRiskMinor: '1',
  };
  const fractional = assess(limits);
  assert.equal(fractional.code, 'GLOBAL_RISK_CAP');
  assert.equal(fractional.audit.dailyCapMinor, '2');
  assert.equal(fractional.audit.globalCapMinor, '1');
  assert.equal(fractional.audit.prospectiveRiskMinor, '2');
  assert.equal(assess({ ...limits, ownFunds: cash('200') }).code, 'ALLOW');
  const priceFx = fx('EUR', 'USD', '101', '100');
  const converted = { ...cash('300'), priceCurrency: 'EUR', priceFx };
  const decision = assess({ ...limits, ownFunds: converted });
  assert.equal(decision.audit.dailyLossMinor, '2');
  assert.equal(decision.audit.positionRiskMinor, '2');
  assert.equal(decision.code, 'GLOBAL_RISK_CAP');
});

test('FX rounds equity down and credit, loss and risk up', () => {
  const equityFloor = assess({
    ownFunds: {
      currency: 'USD', sourceCurrency: 'EUR', scale: 2, equityMinor: '10001', creditMinor: '0',
      observedAt: NOW, fx: fx('EUR', 'USD', '110', '100'), priceCurrency: 'EUR',
      priceFx: fx('EUR', 'USD', '110', '100'),
    },
    positionRiskMinor: '111',
    dailyLossMinor: '0',
  });
  assert.equal(equityFloor.audit.referenceMinor, '11001');
  assert.equal(equityFloor.code, 'POSITION_RISK_CAP');
  assert.equal(equityFloor.audit.positionRiskMinor, '123');

  const lossCeil = assess({
    ownFunds: cash('10100'),
    positionRiskMinor: '1',
    dailyLossMinor: '91',
    lossCurrency: 'EUR',
    lossFx: fx('EUR', 'USD', '110', '100'),
  });
  assert.equal(lossCeil.code, 'DAILY_LOSS_CAP');
  assert.equal(lossCeil.audit.dailyLossMinor, '101');

  const creditCeil = assess({
    ownFunds: {
      currency: 'USD', sourceCurrency: 'EUR', scale: 2, equityMinor: '10100', creditMinor: '1',
      observedAt: NOW, fx: fx('EUR', 'USD', '1', '100'), priceCurrency: 'USD', priceFx: null,
    },
    positionRiskMinor: '1',
    dailyLossMinor: '1',
  });
  assert.equal(creditCeil.audit.referenceMinor, '100');
  assert.equal(creditCeil.code, 'DAILY_LOSS_CAP');
});

test('same-currency FX and stale or future capital observations are refused', () => {
  assert.equal(assess({
    ownFunds: { ...cash('1000000'), fx: fx('USD', 'USD', '1', '1') },
  }).code, 'FX_IDENTITY_VIOLATION');
  assert.equal(assess({
    ownFunds: { ...cash('1000000'), observedAt: NOW - 300_001 },
    maxDataAgeMs: 1_000_000_000,
  }).code, 'REFERENCE_CAPITAL_STALE');
  assert.equal(assess({
    ownFunds: { ...cash('1000000'), observedAt: NOW + 5_001 },
  }).code, 'OBSERVATION_IN_FUTURE');
});

test('a stale or future FX rate cannot fund the 1% cap', () => {
  const eur = {
    currency: 'USD' as const, sourceCurrency: 'EUR' as const, scale: 2 as const,
    equityMinor: '1000000', creditMinor: '0', observedAt: NOW, priceCurrency: 'USD' as const, priceFx: null,
  };
  const stale = { ...fx('EUR', 'USD', '1', '1'), observedAt: NOW - 300_001 };
  assert.equal(assess({
    ownFunds: { ...eur, fx: stale }, maxDataAgeMs: 1_000_000_000, positionRiskMinor: '1',
  }).code, 'FX_STALE');
  const future = { ...fx('EUR', 'USD', '1', '1'), observedAt: NOW + 5_001 };
  assert.equal(assess({
    ownFunds: { ...eur, fx: future }, positionRiskMinor: '1',
  }).code, 'OBSERVATION_IN_FUTURE');
  const fresh = { ...fx('EUR', 'USD', '1', '1'), observedAt: NOW - 300_000 };
  assert.equal(assess({
    ownFunds: { ...eur, fx: fresh }, maxDataAgeMs: 1_000_000_000, positionRiskMinor: '1',
  }).code, 'ALLOW');
  const stalePrice = { ...fx('GBP', 'USD', '1', '1'), observedAt: NOW - 300_001 };
  assert.equal(assess({
    ownFunds: { ...eur, fx: fresh, priceCurrency: 'GBP', priceFx: stalePrice },
    maxDataAgeMs: 1_000_000_000, positionRiskMinor: '1', dailyLossMinor: '0', lossCurrency: 'USD',
  }).code, 'FX_STALE');
});

test('Kraken quote cash does not invent credit or ignore another asset', () => {
  const proven = krakenQuoteCashOwnFunds({
    symbol: 'BTC/USD', total: { USD: 100_000, BTC: 0 }, credit: 0, observedAt: NOW,
  });
  assert.equal('ownFunds' in proven && proven.ownFunds.equityMinor, '10000000');
  assert.equal('ownFunds' in proven && proven.ownFunds.creditMinor, '0');
  assert.equal(faultCode(krakenQuoteCashOwnFunds({
    symbol: 'BTC/USD', total: { USD: 100_000 }, credit: undefined, observedAt: NOW,
  })), 'REFERENCE_CAPITAL_UNAVAILABLE');
  assert.equal(faultCode(krakenQuoteCashOwnFunds({
    symbol: 'BTC/USD', total: { USD: 10, BTC: 0.01 }, credit: 0, observedAt: NOW,
  })), 'REFERENCE_CAPITAL_INCOMPLETE');
  assert.equal(faultCode(krakenQuoteCashOwnFunds({
    symbol: 'BTC/EUR', total: { EUR: 10 }, credit: 0, observedAt: NOW,
  })), 'REFERENCE_CAPITAL_INCOMPLETE');
});

test('the account read requires explicit credit and refuses credit above equity', () => {
  const account = { balance: 200, equity: 200, credit: 0, currency: 'USD', margin: 0, freeMargin: 200 };
  assert.doesNotThrow(() => assertMtAccount(account));
  const missing = { ...account } as Record<string, unknown>;
  delete missing.credit;
  assert.throws(() => assertMtAccount(missing), /Invalid account amounts or currency/);
  assert.throws(() => assertMtAccount({ ...account, equity: 1, credit: 2 }), /Invalid account amounts or currency/);
  assert.throws(() => assertMtAccount({ ...account, credit: -1 }), /Invalid account amounts or currency/);
});

test('MetaApi cash requires an explicit credit and demo rows invent nothing', () => {
  assert.equal(faultCode(readUsdAccountOwnFunds(200, undefined, NOW)), 'REFERENCE_CAPITAL_UNAVAILABLE');
  const proven = readUsdAccountOwnFunds(200, 0, NOW);
  assert.equal('ownFunds' in proven && proven.ownFunds.equityMinor, '20000');
  assert.equal(demoCashOwnFunds({}), undefined);
  assert.equal(demoCashOwnFunds({ equity_minor: null, credit_minor: null, capital_currency: null,
    capital_scale: null, capital_observed_at: null }), undefined);
  assert.equal(faultCode(demoCashOwnFunds({ equity_minor: '10000000' })), 'REFERENCE_CAPITAL_UNAVAILABLE');
  const demo = demoCashOwnFunds({
    equity_minor: '10000000', credit_minor: '0', capital_currency: 'USD', capital_scale: 2, capital_observed_at: NOW,
  });
  assert.equal('ownFunds' in demo! && demo.ownFunds.equityMinor, '10000000');
  const asText = demoCashOwnFunds({
    equity_minor: '10000000', credit_minor: '0', capital_currency: 'USD',
    capital_scale: '2', capital_observed_at: String(NOW),
  });
  assert.equal('ownFunds' in asText! && asText.ownFunds.observedAt, NOW);
  assert.equal(faultCode(demoCashOwnFunds({
    equity_minor: '1', credit_minor: '2', capital_currency: 'USD', capital_scale: 2, capital_observed_at: NOW,
  })), 'CREDIT_EXCEEDS_EQUITY');
});

test('the gate source has no order transport, environment read, or duplicated kernel control', () => {
  const files = ['reference-capital-gate.ts', 'reference-capital-units.ts', 'reference-capital-cash.ts', 'reference-capital-books.ts'];
  const source = files.map(file => readFileSync(new URL(`./${file}`, import.meta.url), 'utf8')).join('\n');
  assert.equal(/\bfetch\b|\bprocess\.env\b|placeOrder|createOrder|submitOrder/.test(source), false);
  assert.equal(/KILL_SWITCH|MIN_VOLUME|MARGIN_|WITHDRAWAL|assertMinimumAccountMargin|CLOSE_NOT_REDUCING/.test(source), false);
});
