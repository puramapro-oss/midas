import assert from 'node:assert/strict';
import test from 'node:test';
import { level7CheckUserLimits } from './risk-user-limits.ts';

type Decision = Parameters<typeof level7CheckUserLimits>[0];
type Profile = Parameters<typeof level7CheckUserLimits>[1];
type History = Parameters<typeof level7CheckUserLimits>[2];
type Config = Parameters<typeof level7CheckUserLimits>[3];
type Exposure = Parameters<typeof level7CheckUserLimits>[4];
const decision = { action: 'buy', entry_price: 100, stop_loss: 99, position_size_pct: 10, confidence: 0.8 } as Decision;
const profile = { daily_loss_limit_usd: 10, weekly_loss_limit_usd: 20, monthly_loss_limit_usd: 30, capital_usd: 1000 } as Profile;
const config = { max_daily_loss_usd: 10, max_daily_loss_pct: 1, min_confidence: 0.7 } as Config;
const check = (d = decision, c = config, h: History = [], e?: Exposure) => level7CheckUserLimits(d, profile, h, c, e);

test('blocks missing or non-finite decision confidence', () => {
  for (const confidence of [undefined, null, NaN, Infinity, -Infinity, '0.8']) {
    assert.equal(check({ ...decision, confidence } as unknown as Decision).passed, false);
  }
});
test('blocks confidence outside the normalized interval', () => {
  for (const confidence of [-0.01, 1.01, 100]) {
    assert.equal(check({ ...decision, confidence }).passed, false);
  }
});
test('blocks unknown, non-finite or out-of-range minimum confidence', () => {
  for (const min_confidence of [undefined, null, NaN, Infinity, -Infinity, -0.01, 1.01, '0.7']) {
    assert.equal(check(decision, { ...config, min_confidence } as unknown as Config).passed, false);
  }
});
test('rejects sparse loss history instead of silently omitting unknown entries', () => {
  assert.equal(check(decision, config, new Array(1)).passed, false);
});
test('rejects explicitly invalid optional exposure snapshots', () => {
  for (const exposure of [null, 0, false, NaN, '', []]) {
    assert.equal(check(decision, config, [], exposure as unknown as Exposure).passed, false);
  }
});
test('valid low-risk case and exact confidence threshold pass', () => {
  assert.equal(check().passed, true);
  assert.equal(check({ ...decision, confidence: 0.7 }).passed, true);
  assert.equal(check({ ...decision, confidence: 0.6999 }).passed, false);
});
test('loss limit still rejects including the proposed loss and open exposure', () => {
  assert.equal(check(decision, config, [{ pnl: -9, closed_at: Date.now() }] as History).passed, false);
  assert.equal(check(decision, config, [], { newPositionLoss: 2, openPositionsLoss: 8 }).passed, false);
  assert.equal(check(decision, config, [], { newPositionLoss: 2, openPositionsLoss: 1 }).passed, true);
});
test('hold remains non-executing and valid sell continues to work', () => {
  assert.equal(check({ ...decision, action: 'hold' }).passed, true);
  assert.equal(check({ ...decision, action: 'sell', stop_loss: 101 }).passed, true);
});
