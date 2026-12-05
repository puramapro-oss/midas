import test from 'node:test';
import assert from 'node:assert/strict';
import { netRecordedPnl } from './recorded-pnl.ts';

test('gross P&L deducts recorded fees once, including losses', () => {
  assert.equal(netRecordedPnl('20.5', '0.5'), 20);
  assert.equal(netRecordedPnl(-5, 2), -7);
  assert.equal(netRecordedPnl(12), 12);
  assert.equal(netRecordedPnl(0, 0), 0);
});
test('decimal exponents, signs and whitespace remain supported', () => {
  assert.equal(netRecordedPnl(' +1.25e2 ', '2.5e1'), 100);
  assert.equal(netRecordedPnl('-.5', '.25'), -.75);
  assert.equal(netRecordedPnl('0e-500', 0), 0);
});
for (const value of ['0x10', '0b10', '0o10', '1e-9999', '-1e-9999']) {
  test(`invalid persisted decimal ${value} is rejected in P&L`, () => {
    assert.equal(netRecordedPnl(value, 0), null);
  });
  test(`invalid persisted decimal ${value} is rejected in fees`, () => {
    assert.equal(netRecordedPnl(10, value), null);
  });
}
test('missing, negative, nonfinite or overflowing amounts fail closed', () => {
  for (const bad of [null, '', '  ', true, {}, NaN, Infinity, 'Infinity']) {
    assert.equal(netRecordedPnl(bad, 0), null);
    assert.equal(netRecordedPnl(10, bad), null);
  }
  assert.equal(netRecordedPnl(10, -1), null);
  assert.equal(netRecordedPnl(-Number.MAX_VALUE, Number.MAX_VALUE), null);
});
