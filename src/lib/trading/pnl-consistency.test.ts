import test from 'node:test';
import assert from 'node:assert/strict';
import { isPnlConsistent } from './pnl-consistency.ts';

test('buy trade: pnl matches (exit - entry) * quantity', () => {
  assert.equal(isPnlConsistent('buy', 100, 110, 2, 20), true);
});

test('sell trade: pnl matches (entry - exit) * quantity', () => {
  assert.equal(isPnlConsistent('sell', 100, 90, 2, 20), true);
});

test('flags a pnl that does not match the stored formula beyond tolerance', () => {
  assert.equal(isPnlConsistent('buy', 100, 110, 2, 1_000), false);
});

test('tolerates small rounding differences (<=1%)', () => {
  assert.equal(isPnlConsistent('buy', 100, 110, 2, 20.1), true);
});

test('non-evaluable rows (zero/missing price or quantity) are not flagged', () => {
  assert.equal(isPnlConsistent('buy', 0, 110, 2, 999), true);
  assert.equal(isPnlConsistent('buy', 100, 0, 2, 999), true);
  assert.equal(isPnlConsistent('buy', 100, 110, 0, 999), true);
});
