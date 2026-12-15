import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { executeLiveIntent } from './engine.ts';
import { demoSiblingBooks, liveSiblingBooks, noteDemoSiblingReservation, provenCashOwnFunds, siblingExposureMajor } from './reference-capital-gate.ts';
import { assertLiveRisk } from './risk.ts';
import { allowed, intent, NOW, probe, risk } from './own-funds-fixture.ts';

test('pending sibling reservations stay fail-closed and cannot invent Kraken cash', () => {
  const traded = { provider: 'metaapi' as const, accountId: 'mt5-demo' };
  const metaOpen = intent({ provider: 'metaapi', symbol: 'LTCUSD', type: 'market', quantity: 0.01, limitPrice: undefined,
    expectedPrice: 60, stopLoss: 59, takeProfit: 62 });
  const metaRisk = { credentialProvider: 'metaapi' as const, quantityMultiplier: 1, referencePrice: 60,
    ownFunds: provenCashOwnFunds(NOW, '10000000', '0') };
  const reserved = liveSiblingBooks('metaapi', [], [], [{ provider: 'kraken', intent: { operation: 'open', quantity: 1, expectedPrice: 10 } }]);
  assert.equal(reserved.length, 1);
  assert.equal(reserved[0].ownFunds, undefined);
  assert.equal(reserved[0].exposureMinor, null);
  assert.equal(reserved[0].ownFundsFault, 'REFERENCE_CAPITAL_UNAVAILABLE');
  assert.throws(() => assertLiveRisk(metaOpen, risk({ ...metaRisk, siblingBooks: reserved })), /CROSS_ACCOUNT_EXPOSURE_UNPROVEN/);
  assert.deepEqual(liveSiblingBooks('metaapi', [], [], [{ provider: 'kraken', intent: { operation: 'close' } }]), []);
  const sameProvider = liveSiblingBooks('metaapi', [], [], [{ provider: 'metaapi', intent: { operation: 'open' } }]);
  assert.throws(() => assertLiveRisk(metaOpen, risk({ ...metaRisk, siblingBooks: sameProvider })), /CROSS_ACCOUNT_EXPOSURE_UNPROVEN/);
  assert.equal(liveSiblingBooks('kraken', [], [], { bad: true })[0].accountId, 'unreadable');
  assert.equal(liveSiblingBooks('kraken', [], [], { bad: true })[0].ownFunds, undefined);

  const capital = { equity_minor: '100000', credit_minor: '0', capital_currency: 'USD', capital_scale: 2, capital_observed_at: NOW };
  const books = demoSiblingBooks([{ provider: 'metaapi', account_id: 'other', loss: 0, ...capital }], traded);
  assert.equal(noteDemoSiblingReservation(books, {
    provider: 'metaapi', account_id: 'mt5-demo', multiplier: 1,
    intent: { operation: 'open', quantity: 1, expectedPrice: 10 },
  }, traded), false);
  assert.equal(books[0].hasPosition, false);
  assert.equal(noteDemoSiblingReservation(books, {
    provider: 'metaapi', account_id: 'other', multiplier: '1',
    intent: { operation: 'open', quantity: '0.015', expectedPrice: '1' },
  }, traded), true);
  assert.equal(books[0].exposureMinor, '2');
  assert.equal(books[0].ownFunds?.equityMinor, '100000');
  assert.equal(books[0].ownFunds?.creditMinor, '0');
  assert.equal(siblingExposureMajor(books), 0.02);
  assert.throws(() => assertLiveRisk(intent(), risk({
    ownFunds: provenCashOwnFunds(NOW, '99999', '0'), siblingBooks: books,
  })), /POSITION_RISK_CAP/);
  const loose = { ...risk().limits, maxDailyLoss: 100_000 };
  assert.throws(() => assertLiveRisk(intent(), risk({
    dailyLoss: 10, limits: loose, siblingBooks: [{ ...books[0], dailyLossMinor: '1000' }],
  })), /DAILY_LOSS_CAP/);

  const unpriced = demoSiblingBooks([{ provider: 'metaapi', account_id: 'other', quantity: 1, entry_price: 0,
    multiplier: 1, loss: 0, ...capital }], traded);
  assert.equal(unpriced[0].exposureMinor, null);
  noteDemoSiblingReservation(unpriced, {
    provider: 'metaapi', account_id: 'other', multiplier: 1,
    intent: { operation: 'open', quantity: 1, expectedPrice: 50 },
  }, traded);
  assert.equal(unpriced[0].exposureMinor, null);
  assert.equal(unpriced[0].ownFunds?.creditMinor, '0');
  assert.equal(siblingExposureMajor(unpriced), 0);

  const bare = demoSiblingBooks([{ provider: 'kraken', account_id: 'kraken', loss: 0 }], traded);
  assert.deepEqual(bare.slice(), []);
  assert.equal(noteDemoSiblingReservation(bare, {
    provider: 'kraken', account_id: 'kraken', multiplier: 1,
    intent: { quantity: 1, expectedPrice: 10 },
  }, traded), true);
  assert.equal(bare[0].ownFunds, undefined);
  assert.equal(bare[0].ownFundsFault, 'REFERENCE_CAPITAL_UNAVAILABLE');
  assert.equal(bare[0].exposureMinor, null);
  assert.throws(() => assertLiveRisk(metaOpen, risk({ ...metaRisk, siblingBooks: bare })), /CROSS_ACCOUNT_EXPOSURE_UNPROVEN/);
  noteDemoSiblingReservation(bare, {
    provider: 'kraken', account_id: 'kraken', multiplier: 1,
    intent: { quantity: 2, expectedPrice: 10 },
  }, traded);
  assert.equal(bare.length, 1);

  const valued = demoSiblingBooks([{ provider: 'metaapi', account_id: 'other', loss: 0, ...capital }], traded);
  noteDemoSiblingReservation(valued, {
    provider: 'metaapi', account_id: 'other', multiplier: 1,
    intent: { operation: 'open', quantity: 20, expectedPrice: 100 },
  }, traded);
  assert.equal(siblingExposureMajor(valued), 2000);
  assert.throws(() => assertLiveRisk(intent(), risk({
    currentExposure: siblingExposureMajor(valued), siblingBooks: valued,
  })), /MAX_EXPOSURE_EXCEEDED/);
});

test('idle unproven siblings neither raise the ceiling nor block, and an active one fails closed', () => {
  const order = intent();
  const loose = { ...risk().limits, maxDailyLoss: 100_000 };
  const idle = {
    provider: 'metaapi' as const, accountId: 'mt-idle', dailyLossMinor: '0', exposureMinor: null, hasPosition: false,
    ownFunds: provenCashOwnFunds(1, '500000', '0'),
  };
  assert.throws(() => assertLiveRisk(order, risk({ dailyLoss: 10, limits: loose, siblingBooks: [idle] })), /DAILY_LOSS_CAP/);
  const activeStale = { ...idle, hasPosition: true, exposureMinor: '1' };
  assert.throws(() => assertLiveRisk(order, risk({ siblingBooks: [activeStale] })), /REFERENCE_CAPITAL_STALE/);
  const eur = {
    ...idle, accountId: 'mt-eur', ownFunds: { ...provenCashOwnFunds(NOW, '500000', '0'), currency: 'EUR', sourceCurrency: 'EUR', priceCurrency: 'EUR' },
  };
  assert.throws(() => assertLiveRisk(order, risk({ dailyLoss: 10, limits: loose, siblingBooks: [eur] })), /DAILY_LOSS_CAP/);
  assert.throws(() => assertLiveRisk(order, risk({
    siblingBooks: [{ ...eur, hasPosition: true, exposureMinor: '1' }],
  })), /FX_UNPROVEN/);
  assert.throws(() => assertLiveRisk(order, risk({
    siblingBooks: [{ ...idle, accountId: '', ownFunds: provenCashOwnFunds(NOW) }],
  })), /INVALID_INPUT/);
  assert.throws(() => assertLiveRisk(order, risk({
    siblingBooks: [
      { ...idle, accountId: 'mt-2', ownFunds: provenCashOwnFunds(NOW) },
      { ...idle, accountId: 'mt-2', ownFunds: provenCashOwnFunds(NOW) },
    ],
  })), /INVALID_INPUT/);
  assert.throws(() => assertLiveRisk(order, risk({
    siblingBooks: [{ ...idle, ownFunds: provenCashOwnFunds(NOW), dailyLossMinor: '01' }],
  })), /INVALID_INPUT/);
  const traded = { provider: 'metaapi' as const, accountId: 'mt5-demo' };
  assert.deepEqual(demoSiblingBooks([{
    provider: 'metaapi', account_id: 'eur-idle', loss: 0, equity_minor: '100', credit_minor: '0',
    capital_currency: 'EUR', capital_scale: 2, capital_observed_at: NOW,
  }], traded), []);
  const incomplete = demoSiblingBooks([{
    provider: 'metaapi', account_id: 'partial', quantity: 1, entry_price: 10, multiplier: 1, loss: 0,
    equity_minor: '100',
  }], traded);
  assert.equal(incomplete[0].ownFunds, undefined);
  assert.equal(incomplete[0].ownFundsFault, 'REFERENCE_CAPITAL_UNAVAILABLE');
});

test('a reducing close does not require own funds', () => {
  const close = intent({ operation: 'close', side: 'buy', stopLoss: 0, takeProfit: 0 });
  assert.doesNotThrow(() => assertLiveRisk(close, risk({
    ownFunds: undefined, ownFundsFault: 'REFERENCE_CAPITAL_UNAVAILABLE', siblingBooks: undefined,
    positionSignedQuantity: -0.01,
  })));
});

test('a fresh armed switch or user stop allows only a proven reducing close', () => {
  const close = intent({ operation: 'close', side: 'buy', stopLoss: 0, takeProfit: 0 });
  const book = {
    positionSignedQuantity: -0.01, ownFunds: undefined, ownFundsFault: 'REFERENCE_CAPITAL_UNAVAILABLE', siblingBooks: undefined,
  };
  assert.throws(() => assertLiveRisk(close, risk({ ...book, marketObservedAt: 1 })), /MARKET_DATA_STALE/);
  assert.doesNotThrow(() => assertLiveRisk(close, risk({ ...book, killSwitch: 'armed' })));
  assert.doesNotThrow(() => assertLiveRisk(close, risk({ ...book, userEmergencyStop: true })));
  assert.throws(() => assertLiveRisk(close, risk({ ...book, killSwitch: 'unavailable' })), /KILL_SWITCH_NOT_CLEAR/);
  assert.throws(() => assertLiveRisk(close, risk({ ...book, killSwitchObservedAt: 1 })), /KILL_SWITCH_STALE/);
  assert.throws(() => assertLiveRisk(intent(), risk({ killSwitch: 'armed' })), /KILL_SWITCH_NOT_CLEAR/);
  assert.throws(() => assertLiveRisk(intent(), risk({ userEmergencyStop: true })), /USER_EMERGENCY_STOP_ACTIVE/);
  assert.throws(() => assertLiveRisk(intent({ operation: 'close', side: 'sell', stopLoss: 0, takeProfit: 0 }), risk({
    ...book, killSwitch: 'armed',
  })), /KILL_SWITCH_NOT_CLEAR/);
  assert.throws(() => assertLiveRisk(intent({ operation: 'close', side: 'sell', stopLoss: 0, takeProfit: 0 }), risk({
    ...book, userEmergencyStop: true,
  })), /USER_EMERGENCY_STOP_ACTIVE/);
});

test('stale FX never funds another account and never reaches the ledger', async () => {
  const staleFx = {
    ...provenCashOwnFunds(NOW, '100000000', '0'),
    sourceCurrency: 'EUR' as const,
    fx: { base: 'EUR', quote: 'USD', numerator: '1', denominator: '1', observedAt: NOW - 1_001 },
  };
  const checked = probe();
  const rejected = await executeLiveIntent({
    intent: intent(), risk: risk({ ownFunds: staleFx }), ledger: checked.ledger, adapter: checked.adapter, environment: allowed,
  });
  assert.equal(rejected.state, 'rejected');
  assert.equal(rejected.reason, 'FX_STALE');
  assert.equal(checked.calls.prepare, 0);
  assert.equal(checked.calls.submit, 0);
  const freshFx = { ...staleFx, fx: { ...staleFx.fx, observedAt: NOW - 1_000 } };
  assert.doesNotThrow(() => assertLiveRisk(intent(), risk({ ownFunds: freshFx })));
  assert.throws(() => assertLiveRisk(intent(), risk({
    ownFunds: { ...staleFx, fx: { ...staleFx.fx, observedAt: NOW + 5_001 } },
  })), /OBSERVATION_IN_FUTURE/);
  assert.throws(() => assertLiveRisk(intent(), risk({
    siblingBooks: [{
      provider: 'metaapi', accountId: 'mt-fx', hasPosition: true, exposureMinor: '1', dailyLossMinor: '0',
      ownFunds: {
        ...provenCashOwnFunds(NOW, '999999999', '0'), sourceCurrency: 'EUR',
        fx: { base: 'EUR', quote: 'USD', numerator: '100', denominator: '1', observedAt: 1 },
      },
    }],
  })), /FX_UNPROVEN/);
});

test('MetaApi lot risk uses contract size and explicit credit, including the exact 1% sell', () => {
  const base = risk({
    credentialProvider: 'metaapi', quantityMultiplier: 100, referencePrice: 60.01,
    ownFunds: provenCashOwnFunds(NOW, '20000', '0'),
    limits: { ...risk().limits, maxOrderNotional: 1_000, maxDailyLoss: 1_000, maxExposure: 10_000 },
  });
  const buy = intent({
    provider: 'metaapi', symbol: 'LTCUSD', type: 'market', quantity: 0.01, limitPrice: undefined,
    expectedPrice: 60, stopLoss: 59, takeProfit: 62,
  });
  assert.doesNotThrow(() => assertLiveRisk(buy, base));
  assert.throws(() => assertLiveRisk(buy, {
    ...base, ownFunds: provenCashOwnFunds(NOW, '20000', '10000'),
  }), /POSITION_RISK_CAP/);
  const sell = intent({
    provider: 'metaapi', symbol: 'LTCUSD', side: 'sell', type: 'market', quantity: 0.01, limitPrice: undefined,
    expectedPrice: 60, stopLoss: 62, takeProfit: 58,
  });
  assert.doesNotThrow(() => assertLiveRisk(sell, base));
});

test('executeRiskCheckedIntent checks own funds before prepare and submit', () => {
  const source = readFileSync(new URL('./engine.ts', import.meta.url), 'utf8');
  const kernel = source.slice(source.indexOf('async function executeRiskCheckedIntent'));
  const riskAt = kernel.indexOf('assertLiveRisk(');
  const prepareAt = kernel.indexOf('ledger.prepare(');
  const submitAt = kernel.indexOf('adapter.submit(');
  assert.ok(riskAt >= 0 && prepareAt > riskAt && submitAt > prepareAt);
  const riskSource = readFileSync(new URL('./risk.ts', import.meta.url), 'utf8');
  const closeAt = riskSource.indexOf("if (intent.operation === 'close')");
  const slippageAt = riskSource.indexOf("'MAX_SLIPPAGE_EXCEEDED'");
  const capsAt = riskSource.indexOf('assertOwnFundsCaps(');
  assert.ok(closeAt >= 0 && closeAt < slippageAt && slippageAt < capsAt);
  const admission = readFileSync(new URL('./server-admission.ts', import.meta.url), 'utf8');
  const clockAt = admission.indexOf('requireKrakenQuoteTime(');
  const balanceAt = admission.indexOf('exchange.fetchBalance()');
  const caughtAt = admission.indexOf("krakenCapital = { fault: 'REFERENCE_CAPITAL_UNAVAILABLE' }");
  const exposureAt = admission.indexOf("finite(positionTicker.last, 'KRAKEN_POSITION_PRICE')");
  assert.ok(clockAt >= 0 && clockAt < balanceAt && balanceAt < caughtAt && caughtAt < exposureAt);
  const balanceWindow = admission.slice(balanceAt - 180, caughtAt);
  assert.match(balanceWindow, /try \{/);
  const snapshot = readFileSync(new URL('./account-scope-postgres.ts', import.meta.url), 'utf8');
  const stripAt = snapshot.indexOf('delete quote.ownFunds');
  const bookAt = snapshot.indexOf('delete quote.siblingBooks');
  assert.ok(stripAt >= 0 && bookAt > stripAt);
  assert.equal(snapshot.includes('equity_minor'), false);
  const books = readFileSync(new URL('./reference-capital-books.ts', import.meta.url), 'utf8');
  const liveAt = books.indexOf('export function liveSiblingBooks');
  const liveBody = books.slice(liveAt, books.indexOf('export interface DemoSiblingSource'));
  assert.equal(/fetchBalance|credit:\s*0|equityMinor/.test(liveBody), false);
  const noteAt = books.indexOf('export function noteDemoSiblingReservation');
  const noteBody = books.slice(noteAt, books.indexOf('export function siblingExposureMajor'));
  assert.ok(noteAt > liveAt);
  assert.equal(/fetchBalance|credit:\s*0|equityMinor/.test(noteBody), false);
  const paper = readFileSync(new URL('../constants/risk.ts', import.meta.url), 'utf8');
  assert.match(paper, /MAX_DAILY_DRAWDOWN_PCT = 3/);
  assert.match(paper, /MAX_POSITION_SIZE_PCT = 5/);
  const manager = readFileSync(new URL('../trading/risk-manager.ts', import.meta.url), 'utf8');
  assert.match(manager, /max_daily_loss_pct: 1/);
  const liveGuard = readFileSync(new URL('../../../supabase/migrations/20261020190000_live_execution_identity_guards.sql', import.meta.url), 'utf8');
  assert.match(liveGuard, /LIVE_ACCOUNT_UNRESOLVED/);
});
