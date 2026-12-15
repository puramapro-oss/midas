import assert from 'node:assert/strict';
import test from 'node:test';
import { executeLiveIntent } from './engine.ts';
import { allowed, intent, NOW, probe, risk } from './own-funds-fixture.ts';
import { liveSiblingBooks, provenCashOwnFunds } from './reference-capital-gate.ts';
import { assertLiveRisk } from './risk.ts';

test('daily net loss and proposed stop share the global 1% before prepare', async () => {
  const order = intent({ quantity: 0.006 });
  assert.doesNotThrow(() => assertLiveRisk(order, risk({ dailyLoss: 4 })));
  const checked = probe();
  const result = await executeLiveIntent({
    intent: order, risk: risk({ dailyLoss: 4.001 }), ledger: checked.ledger, adapter: checked.adapter, environment: allowed,
  });
  assert.equal(result.reason, 'GLOBAL_RISK_CAP');
  assert.deepEqual(checked.calls, { prepare: 0, submit: 0, mark: 0 });
  assert.throws(() => assertLiveRisk(order, risk({ dailyLoss: 10 })), /DAILY_LOSS_CAP/);
  assert.throws(() => assertLiveRisk(intent({ quantity: 0.01001 }), risk()), /POSITION_RISK_CAP/);
});

test('common budget combines distinct proven accounts without lending to a position', () => {
  const sibling = {
    provider: 'metaapi' as const, accountId: 'other', hasPosition: false, exposureMinor: null,
    ownFunds: provenCashOwnFunds(NOW, '150000', '50000'), dailyLossMinor: '700',
  };
  const shared = risk({ dailyLoss: 3, siblingBooks: [sibling] });
  assert.doesNotThrow(() => assertLiveRisk(intent(), shared));
  assert.throws(() => assertLiveRisk(intent(), { ...shared, dailyLoss: 3.01 }), /GLOBAL_RISK_CAP/);
  assert.throws(() => assertLiveRisk(intent(), { ...shared, dailyLoss: 13 }), /DAILY_LOSS_CAP/);
  assert.throws(() => assertLiveRisk(intent({ quantity: 0.01001 }), { ...shared, dailyLoss: 0 }), /POSITION_RISK_CAP/);
  assert.throws(() => assertLiveRisk(intent(), risk({
    siblingBooks: [{ ...sibling, dailyLossMinor: 0 as unknown as string }],
  })), /INVALID_INPUT/);
});

test('worst adverse limit is included for buys and sells', () => {
  assert.throws(() => assertLiveRisk(intent({ limitPrice: 50_001 }), risk()), /POSITION_RISK_CAP/);
  assert.throws(() => assertLiveRisk(intent({
    side: 'sell', stopLoss: 51_000, takeProfit: 48_000, limitPrice: 49_999,
  }), risk()), /POSITION_RISK_CAP/);
  assert.throws(() => assertLiveRisk(intent({ limitPrice: 48_999 }), risk()), /INVALID_PROTECTION_LEVELS/);
});

test('an active legacy book without a proved loss bound cannot fund another opening', () => {
  const order = intent({ quantity: 0.001 });
  for (const patch of [{ currentExposure: 1 }, { openPositions: 1 }, { positionSignedQuantity: -0.001 }]) {
    assert.throws(() => assertLiveRisk(order, risk(patch)), /GLOBAL_RISK_UNPROVEN/);
  }
  assert.throws(() => assertLiveRisk(order, risk({ siblingBooks: [{
    provider: 'metaapi', accountId: 'other', hasPosition: true, exposureMinor: '1', dailyLossMinor: '0',
    ownFunds: provenCashOwnFunds(NOW, '100000', '0'),
  }] })), /GLOBAL_RISK_UNPROVEN/);
  for (const reservations of [null, undefined, [{ provider: 'other' }], [{ provider: 'kraken', intent: { operation: 'open' } }],
    [{ provider: 'metaapi', intent: { operation: 'unexpected' } }]]) {
    const siblingBooks = liveSiblingBooks('kraken', [], [], reservations);
    assert.throws(() => assertLiveRisk(order, risk({ siblingBooks })), /CROSS_ACCOUNT_EXPOSURE_UNPROVEN/);
  }
});

test('a Kraken reduction under an emergency stop still checks execution limits', () => {
  const close = intent({ operation: 'close', side: 'sell', stopLoss: 0, takeProfit: 0 });
  const halted = risk({ positionSignedQuantity: 0.01, killSwitch: 'armed', userEmergencyStop: true,
    ownFunds: undefined, siblingBooks: undefined, currentExposure: 3_000, openPositions: 4, dailyLoss: 300 });
  assert.doesNotThrow(() => assertLiveRisk(close, halted));
  for (const [limit, value, reason] of [
    ['maxLeverage', 0.99, /MAX_LEVERAGE_EXCEEDED/],
    ['maxOrderNotional', 499.99, /MAX_ORDER_NOTIONAL_EXCEEDED/],
    ['maxSpreadBps', 3, /MAX_SPREAD_EXCEEDED/],
    ['maxSlippageBps', 4, /MAX_SLIPPAGE_EXCEEDED/],
  ] as const) {
    assert.throws(() => assertLiveRisk(close, { ...halted, limits: { ...halted.limits, [limit]: value } }), reason);
  }
  assert.throws(() => assertLiveRisk(close, { ...halted, positionSignedQuantity: '0.01' as unknown as number }),
    /INVALID_RISK_INPUT/);
});
