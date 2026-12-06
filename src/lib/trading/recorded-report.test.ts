import test from 'node:test';
import assert from 'node:assert/strict';
import { readPaperTrades, recordedTradeDto, recordedTimestamp, summarizeRecordedTrades, type RecordedTrade } from './recorded-performance.ts';
import { paperHistoryResponse, recordedPagination, recordedPeriod, selectRecordedPeriod, buildRecordedReport, recordedCsv } from './recorded-report.ts';
import type { SupabaseClient } from '@supabase/supabase-js';
const asOf = Date.parse('2026-10-11T12:00:00Z');
const fixture = (id: string, change: Partial<RecordedTrade> = {}): RecordedTrade => ({ id, user_id: 'owner', is_paper_trade: true,
  pair: 'BTC/USDT', side: 'buy', strategy: 'momentum', status: 'closed', quantity: 1, quote_amount: 100,
  entry_price: 100, exit_price: 110, pnl: 10, pnl_basis: 'gross', fees: 2, stop_loss: 95, take_profit: 110,
  exchange: 'paper', created_at: '2026-10-01T00:00:00Z', updated_at: '2026-10-11T12:00:00Z', closed_at: '2026-10-11T12:00:00Z', ...change });

test('120 closed positions plus open/failed positions: page differs from totals, CSV and JSON agree with independent 120*(10-2)', async () => {
  const rows = Array.from({ length: 120 }, (_, i) => fixture(String(i).padStart(4, '0')));
  rows.push(fixture('open', { status: 'open', closed_at: null, exit_price: null, pnl: null, fees: 1, pnl_basis: null }));
  rows.push(fixture('cancelled', { status: 'cancelled', closed_at: null, exit_price: null, pnl: null, fees: 0 }));
  let offset = 0; const offsets: number[] = [];
  const query = { select() { return this; }, eq() { return this; }, lte() { return this; }, order() { return this; },
    range(from: number) { offset = from; offsets.push(from); return this; }, abortSignal(signal: AbortSignal) { assert.equal(signal.aborted, false); return Promise.resolve({ data: rows.slice(offset, offset + 37), count: rows.length, error: null }); } };
  const all = await readPaperTrades({ from: () => query } as unknown as SupabaseClient, 'owner', asOf);
  const api = paperHistoryResponse(all, asOf, { offset: 100, limit: 10 });
  assert.deepEqual(offsets, [0, 37, 74, 111]); assert.equal(api.trades.length, 10); assert.equal(api.pagination.total, 122); assert.equal(api.pagination.hasMore, true);
  assert.equal(api.stats.totalPnl, 960); assert.equal(api.stats.grossPnl, 1200); assert.equal(api.stats.totalFees, 240);
  assert.equal(api.stats.openFees, 1); assert.equal(api.stats.closed, 120); assert.equal(api.stats.open, 1); assert.equal(api.stats.cancelled, 1);
  const report = buildRecordedReport(all, asOf);
  assert.equal(report.summary.netPnl, 960); assert.equal(report.summary.totalTrades, 122); assert.equal(report.summary.closedTrades, 120);
  assert.equal(report.pairBreakdown[0].pnl, 960); assert.equal(report.strategyBreakdown[0].pnl, 960);
  const csv = recordedCsv(all, asOf).trim().split('\r\n').slice(1).map(line => line.split(',').map(cell => cell.replaceAll('"', '')));
  assert.equal(csv.reduce((sum, row) => sum + Number(row[12]), 0), 960);
  assert.equal(csv.filter(row => row[13] === 'closed').reduce((sum, row) => sum + Number(row[11]), 0), 240);
  assert.equal(api.scope.currency, 'USDT'); assert.equal(api.scope.atomicSnapshot, false);
});

test('gross and already-net historical producers agree; unknown provenance fails without guessing', () => {
  const gross = recordedTradeDto(fixture('a'), asOf), net = recordedTradeDto(fixture('b', { pnl: 8, pnl_basis: 'net' }), asOf);
  assert.equal(gross.netPnl, 8); assert.equal(net.netPnl, 8); assert.equal(net.grossPnl, 10); assert.equal(net.recordedPnl, 8);
  assert.throws(() => summarizeRecordedTrades([fixture('x', { pnl_basis: null })], asOf), /HISTORY_BASIS_UNKNOWN/);
});

test('invalid units, dates, currencies and non-finite data cannot become totals', () => {
  for (const change of [ { quantity: -1 }, { quantity: 100 }, { quote_amount: 1 }, { fees: Infinity }, { fees: -1 }, { pnl: NaN },
    { closed_at: '2026-09-01T00:00:00Z' }, { updated_at: '2026-10-12T00:00:00Z' }, { closed_at: '2026-10-11T12:00:00' },
    { created_at: '2026-02-30T00:00:00Z' }, { pair: 'ETH/EUR' }, { exit_price: null },
    { status: 'open', pair: 'ETH/EUR', closed_at: null, pnl: null }, { status: 'open' },
  ] as Partial<RecordedTrade>[]) assert.throws(() => buildRecordedReport([fixture('bad', change)], asOf), /INVALID_HISTORY/);
  assert.equal(recordedTimestamp('2026-10-12T00:30:00+02:00'), Date.parse('2026-10-11T22:30:00Z'));
  assert(Number.isNaN(recordedTimestamp('2026-02-30T00:00:00Z')));
});

test('period uses close date, explicit UTC boundaries, date-only end includes the full day', () => {
  const rows = [fixture('at-start', { closed_at: '2026-10-10T00:00:00Z' }), fixture('before-end', { closed_at: '2026-10-10T23:59:59.999Z' }), fixture('at-end', { closed_at: '2026-10-11T00:00:00Z' })];
  const period = recordedPeriod(new URLSearchParams({ from: '2026-10-10', to: '2026-10-10' }), asOf);
  assert.deepEqual(selectRecordedPeriod(rows, period).map(row => row.id), ['at-start', 'before-end']);
  const equivalent = recordedPeriod(new URLSearchParams({ from: '2026-10-10T02:00:00+02:00', to: '2026-10-11T02:00:00+02:00' }), asOf);
  assert.equal(period.from, equivalent.from); assert.equal(period.to, equivalent.to);
  for (const query of ['from=2026-02-30', 'from=2026-10-10&to=2026-10-09', 'from=2026-10-10&from=2026-10-09', 'to=not-a-date']) assert.throws(() => recordedPeriod(new URLSearchParams(query), asOf), /INVALID_QUERY/);
});

test('undefined empty metrics stay null and pagination rejects ambiguous parameters', () => {
  const empty = paperHistoryResponse([], asOf, { offset: 0, limit: 50 });
  assert.equal(empty.stats.winRate, null); assert.equal(empty.stats.totalPnl, 0); assert.equal(empty.pagination.hasMore, false);
  for (const query of ['limit=0', 'limit=101', 'offset=-1', 'limit=1e2', 'limit=2&limit=3', 'offset=10001']) assert.throws(() => recordedPagination(new URLSearchParams(query)), /INVALID_QUERY/);
});
