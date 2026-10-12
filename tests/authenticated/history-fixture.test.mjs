import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildAuthenticatedHistoryFixture, historyOracleSql } from './history-fixture.mjs';
import { summarizeRecordedTrades } from '../../src/lib/trading/recorded-performance.ts';
const userAId = '11111111-1111-4111-8111-111111111111';
const userBId = '22222222-2222-4222-8222-222222222222';

test('fixture reuses T4 with 122 unique paper rows and separate Auth-owned identities', () => {
  const fixture = buildAuthenticatedHistoryFixture({ userAId, userBId });
  assert.equal(fixture.trades.length, 122);
  assert.equal(new Set(fixture.trades.map(row => row.id)).size, 122);
  assert.ok(fixture.trades.every(row => row.is_paper_trade && row.exchange === 'paper'));
  assert.ok(fixture.profiles.every(profile => profile.role === 'user' && profile.plan === 'free'));
  assert.equal(fixture.trades.filter(row => row.user_id === userAId).length, 120);
  assert.equal(fixture.trades.filter(row => row.user_id === userBId).length, 2);
  assert.deepEqual(fixture, buildAuthenticatedHistoryFixture({ userAId, userBId }));
});

for (const owner of ['A', 'B']) {
  test(`${owner}: independent arithmetic oracle matches actual product summary without double fees`, () => {
    const fixture = buildAuthenticatedHistoryFixture({ userAId, userBId });
    const expected = fixture.expected[owner];
    const rows = fixture.trades.filter(row => row.user_id === expected.userId);
    const gross = rows.reduce((sum, row) => sum + (row.exit_price - row.entry_price) * row.quantity, 0);
    const fees = rows.reduce((sum, row) => sum + row.fees, 0);
    assert.equal(gross, expected.grossPnl); assert.equal(fees, expected.fees);
    assert.equal(gross - fees, expected.netPnl);
    const summary = summarizeRecordedTrades(rows, Date.parse(fixture.provenance.asOf));
    assert.equal(summary.totalTrades, expected.count);
    assert.equal(summary.grossPnl, expected.grossPnl); assert.equal(summary.totalPnl, expected.netPnl);
    assert.equal(summary.totalFees, expected.fees); assert.equal(summary.winningTrades, expected.wins);
    assert.equal(summary.losingTrades, expected.losses);
    assert.deepEqual(Array.from({ length: Math.ceil(rows.length / 50) }, (_, i) => rows.slice(i * 50, (i + 1) * 50).length), expected.pageSizes);
  });
}

test('invalid, identical or case-variant owners are refused; no SQL value interpolation', () => {
  for (const pair of [{ userAId: 'owner', userBId }, { userAId, userBId: userAId }, { userAId: "';DROP TABLE trades", userBId }]) {
    assert.throws(() => buildAuthenticatedHistoryFixture(pair));
  }
  const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  assert.throws(() => buildAuthenticatedHistoryFixture({ userAId: id, userBId: id.toUpperCase() }));
  assert.match(historyOracleSql, /user_id = \$1::uuid/);
  assert.match(historyOracleSql, /pnl - fees/);
});
