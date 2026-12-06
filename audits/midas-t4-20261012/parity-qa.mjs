import assert from 'node:assert/strict';
import { writeFileSync, readFileSync } from 'node:fs';
import { sourceLoader, TestResponse } from './source-loader.mjs';
import { syntheticHistory, syntheticAsOf } from './synthetic-history.mjs';
const rows = syntheticHistory(); let offset = 0;
const query = { select() { return this; }, eq() { return this; }, lte() { return this; }, order() { return this; }, range(start) { offset = start; return this; },
  abortSignal: async () => ({ data: rows.slice(offset, offset + 37), count: 120, error: null }) };
const db = { auth: { getUser: async () => ({ data: { user: { id: 'owner' } }, error: null }) }, from: () => query };
const load = sourceLoader({ 'next/server': { NextResponse: TestResponse }, 'next/headers': { cookies: async () => ({ getAll: () => [] }) },
  '@supabase/ssr': { createServerClient: () => db }, '@/lib/exchange/binance-public': {}, '@/lib/utils/rate-limiter': {}, '@/lib/trading/paper-trading': {} });
const originalNow = Date.now;
Date.now = () => syntheticAsOf;
try {
  const paper = await (await load('src/app/api/paper/trades/route.ts').GET(new Request('https://local.test/?limit=10'))).json();
  const report = await (await load('src/app/api/export/report/route.ts').GET(new Request('https://local.test/'))).json();
  const csv = await (await load('src/app/api/export/trades/route.ts').GET(new Request('https://local.test/'))).text();
  // Fixture has no commas or embedded quotes; sum CSV cells independently of production aggregators.
  const records = csv.trimEnd().split('\r\n').slice(1).map(line => line.split(',').map(cell => cell.replace(/^"|"$/g, '')));
  const sumColumn = i => records.reduce((sum, cells) => sum + Number(cells[i]), 0);
  assert.equal(records.length, 120); assert.equal(sumColumn(10), 1200); assert.equal(sumColumn(11), 240); assert.equal(sumColumn(12), 960);
  assert.equal(paper.trades.length, 10); assert.equal(paper.stats.total, 120); assert.equal(paper.stats.totalPnl, 960);
  assert.equal(report.summary.grossPnl, 1200); assert.equal(report.summary.totalFees, 240); assert.equal(report.summary.netPnl, 960);
  const pdf = readFileSync(new URL('./synthetic-weekly.txt', import.meta.url), 'utf8');
  for (const text of ['P&L brut : 1200.00 USDT', 'Frais enregistrés : 240.00 USDT', 'P&L net : 960.00 USDT']) assert(pdf.includes(text));
  for (const [name, data] of [['synthetic-history.json', rows], ['synthetic-paper.json', paper], ['synthetic-report.json', report]]) writeFileSync(new URL(name, import.meta.url), JSON.stringify(data, null, 2) + '\n');
  writeFileSync(new URL('./synthetic-trades.csv', import.meta.url), csv);
  const evidence = { positions: 120, displayed: 10, gross: 1200, fees: 240, net: 960, currency: 'USDT',
    asOf: new Date(syntheticAsOf).toISOString(), sameFixture: 'synthetic-history.mjs', paperHandler: 'PASS', jsonHandler: 'PASS', csvHandler: 'PASS', pdfText: 'PASS', screen: 'NOT_TESTED_T7' };
  writeFileSync(new URL('./parity-qa.json', import.meta.url), JSON.stringify(evidence, null, 2) + '\n');
  console.log(JSON.stringify(evidence));
} finally { Date.now = originalNow; }
