import assert from 'node:assert/strict';
import test from 'node:test';
import { executeLiveIntent } from './engine.ts';
import { demoSiblingBooks, liveSiblingBooks, provenCashOwnFunds } from './reference-capital-gate.ts';
import { assertLiveRisk } from './risk.ts';
import type { LiveExecutionLedger } from './types.ts';
import { allowed, intent, NOW, probe, risk } from './own-funds-fixture.ts';

test('restart, duplicate, stale data and network failure never submit a second order', async () => {
  const order = intent();
  const existing = { intent: order, state: 'unknown' as const, providerOrderId: 'K-1', updatedAt: NOW };
  let submits = 0;
  let reconciles = 0;
  const filled = {
    providerOrderId: 'K-1', clientOrderId: order.idempotencyKey, status: 'filled' as const,
    filledQuantity: 0.01, averagePrice: 50_000, fees: 1, observedAt: NOW + 1,
  };
  const ledger: LiveExecutionLedger = {
    prepare: async () => ({ inserted: false, record: existing }),
    mark: async () => ({ intent: order, state: 'unknown', updatedAt: NOW }),
  };
  const adapter = {
    submit: async () => { submits += 1; throw new Error('SUBMIT_REACHED'); },
    reconcile: async () => {
      reconciles += 1;
      if (reconciles === 1) throw new Error('network down');
      return filled;
    },
  };
  const first = await executeLiveIntent({ intent: order, risk: risk(), ledger, adapter, environment: allowed });
  const second = await executeLiveIntent({ intent: order, risk: risk(), ledger, adapter, environment: allowed });
  assert.equal(first.state, 'unknown');
  assert.equal(first.reason, 'RECONCILIATION_UNAVAILABLE');
  assert.equal(second.state, 'confirmed');
  assert.equal(second.replayed, true);
  assert.equal(submits, 0);
  assert.equal(reconciles, 2);

  let blockedSubmit = 0;
  const down = await executeLiveIntent({
    intent: order, risk: risk(),
    ledger: {
      prepare: async () => { throw new Error('db down'); },
      mark: async () => ({ intent: order, state: 'unknown', updatedAt: NOW }),
    },
    adapter: {
      submit: async () => { blockedSubmit += 1; throw new Error('SUBMIT_REACHED'); },
      reconcile: async () => filled,
    },
    environment: allowed,
  });
  assert.equal(down.reason, 'DURABLE_LEDGER_UNAVAILABLE');
  assert.equal(blockedSubmit, 0);

  const stale = probe();
  const staleResult = await executeLiveIntent({
    intent: order, risk: risk({ marketObservedAt: 1 }), ledger: stale.ledger, adapter: stale.adapter, environment: allowed,
  });
  assert.equal(staleResult.reason, 'MARKET_DATA_STALE');
  assert.equal(stale.calls.prepare, 0);
  assert.equal(stale.calls.submit, 0);

  const halted = probe();
  const haltedResult = await executeLiveIntent({
    intent: order, risk: risk({ killSwitch: 'armed' }), ledger: halted.ledger, adapter: halted.adapter, environment: allowed,
  });
  assert.equal(haltedResult.reason, 'KILL_SWITCH_NOT_CLEAR');
  assert.equal(halted.calls.prepare, 0);
  assert.equal(halted.calls.submit, 0);
});

test('an opening over 1% of equity minus credit never reaches the ledger', async () => {
  const order = intent();
  const tight = risk({ ownFunds: provenCashOwnFunds(NOW, '99999', '0') });
  assert.throws(() => assertLiveRisk(order, tight), /POSITION_RISK_CAP/);
  const gate = probe();
  const result = await executeLiveIntent({
    intent: order, risk: tight, ledger: gate.ledger, adapter: gate.adapter, environment: allowed,
  });
  assert.equal(result.reason, 'POSITION_RISK_CAP');
  assert.equal(gate.calls.prepare, 0);
  assert.equal(gate.calls.submit, 0);
  assert.equal(gate.calls.mark, 0);
});

test('stop risk of exactly 1% passes the kernel and reaches prepare, not a second submit path', async () => {
  const order = intent();
  assert.doesNotThrow(() => assertLiveRisk(order, risk()));
  const gate = probe();
  const result = await executeLiveIntent({
    intent: order, risk: risk(), ledger: gate.ledger, adapter: gate.adapter, environment: allowed,
  });
  assert.equal(result.state, 'confirmed');
  assert.equal(gate.calls.prepare, 1);
  assert.equal(gate.calls.submit, 0);
});

test('credit, the larger stop distance and a loose daily ceiling stay inside assertLiveRisk', () => {
  const order = intent();
  assert.throws(() => assertLiveRisk(order, risk({
    ownFunds: provenCashOwnFunds(NOW, '100000', '90000'),
  })), /POSITION_RISK_CAP/);
  assert.throws(() => assertLiveRisk(intent({ expectedPrice: 49_900 }), risk({
    referencePrice: 50_000, ownFunds: provenCashOwnFunds(NOW, '90000', '0'),
  })), /POSITION_RISK_CAP/);
  assert.throws(() => assertLiveRisk(order, risk({
    dailyLoss: 10, limits: { ...risk().limits, maxDailyLoss: 100_000 },
  })), /DAILY_LOSS_CAP/);
  assert.throws(() => assertLiveRisk(order, risk({
    dailyLoss: 200, ownFunds: provenCashOwnFunds(NOW),
  })), /MAX_DAILY_LOSS_REACHED/);
  assert.throws(() => assertLiveRisk(order, risk({ marketObservedAt: 1, ownFunds: undefined })), /MARKET_DATA_STALE/);
  assert.throws(() => assertLiveRisk(order, risk({ ownFunds: undefined })), /REFERENCE_CAPITAL_UNAVAILABLE/);
  assert.throws(() => assertLiveRisk(intent({ expectedPrice: 50_000 }), risk({ referencePrice: 48_000 })),
    /INVALID_PROTECTION_LEVELS/);
});

test('other accounts share the daily ceiling and cannot invent Kraken capital', () => {
  const order = intent();
  const loose = { ...risk().limits, maxDailyLoss: 100_000 };
  const sibling = {
    provider: 'metaapi' as const, accountId: 'mt-2', ownFunds: provenCashOwnFunds(NOW, '100000', '0'),
    dailyLossMinor: '0', exposureMinor: null, hasPosition: false,
  };
  assert.throws(() => assertLiveRisk(order, risk({ siblingBooks: undefined })), /CROSS_ACCOUNT_BOOK_UNPROVEN/);
  assert.throws(() => assertLiveRisk(order, risk({ siblingBooks: undefined, marketObservedAt: 1 })), /MARKET_DATA_STALE/);
  assert.throws(() => assertLiveRisk(order, risk({ killSwitch: 'armed', siblingBooks: undefined })), /KILL_SWITCH_NOT_CLEAR/);
  assert.throws(() => assertLiveRisk(order, risk({ dailyLoss: 10, limits: loose, siblingBooks: [] })), /DAILY_LOSS_CAP/);
  assert.doesNotThrow(() => assertLiveRisk(order, risk({ dailyLoss: 10, limits: loose, siblingBooks: [sibling] })));
  assert.throws(() => assertLiveRisk(order, risk({
    dailyLoss: 10, limits: loose, siblingBooks: [{ ...sibling, dailyLossMinor: '1000' }],
  })), /DAILY_LOSS_CAP/);
  assert.throws(() => assertLiveRisk(order, risk({
    siblingBooks: [{ provider: 'kraken', accountId: 'kraken', ownFunds: provenCashOwnFunds(NOW),
      dailyLossMinor: '0', exposureMinor: null, hasPosition: false }],
  })), /INVALID_INPUT/);
  const krakenPosition = liveSiblingBooks('metaapi', [{ provider: 'kraken', signed_quantity: 0.1 }], [], []);
  assert.equal(krakenPosition[0].ownFunds, undefined);
  assert.equal(krakenPosition[0].exposureMinor, null);
  const metaOpen = intent({ provider: 'metaapi', symbol: 'LTCUSD', type: 'market', quantity: 0.01, limitPrice: undefined,
    expectedPrice: 60, stopLoss: 59, takeProfit: 62 });
  const metaRisk = { credentialProvider: 'metaapi' as const, quantityMultiplier: 1, referencePrice: 60,
    ownFunds: provenCashOwnFunds(NOW, '10000000', '0') };
  assert.throws(() => assertLiveRisk(metaOpen, risk({ ...metaRisk, siblingBooks: krakenPosition })), /CROSS_ACCOUNT_EXPOSURE_UNPROVEN/);
  assert.deepEqual(liveSiblingBooks('metaapi', [], [{ provider: 'kraken', realized_pnl: 0, fees: 0 }], []), []);
  const krakenLoss = liveSiblingBooks('metaapi', [], [{ provider: 'kraken', realized_pnl: -5, fees: 1 }], []);
  assert.equal(krakenLoss[0].ownFunds, undefined);
  assert.equal(krakenLoss[0].dailyLossMinor, null);
  assert.throws(() => assertLiveRisk(metaOpen, risk({ ...metaRisk, siblingBooks: krakenLoss })), /CROSS_ACCOUNT_LOSS_UNPROVEN/);
  const unproven = demoSiblingBooks([{ provider: 'metaapi', account_id: 'other', quantity: 1, entry_price: 10,
    multiplier: 1, loss: 1 }], { provider: 'metaapi', accountId: 'mt5-demo' });
  assert.equal(unproven[0].ownFunds, undefined);
  assert.equal(unproven[0].ownFundsFault, 'REFERENCE_CAPITAL_UNAVAILABLE');
  const proven = demoSiblingBooks([{ provider: 'metaapi', account_id: 'other', loss: 0, equity_minor: '100000',
    credit_minor: '0', capital_currency: 'USD', capital_scale: 2, capital_observed_at: NOW }],
  { provider: 'metaapi', accountId: 'mt5-demo' });
  assert.equal(proven[0].ownFunds?.equityMinor, '100000');
  assert.equal(proven[0].ownFunds?.creditMinor, '0');
});
