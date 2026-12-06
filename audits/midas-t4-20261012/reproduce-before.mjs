import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
const root = fileURLToPath(new URL('../../', import.meta.url));
const sourceCommit = 'e3ae5f817bcd1a5d543f09b7da9691e862fcd42e';
const require = createRequire(new URL('../../package.json', import.meta.url));
const ts = require('typescript');
function compile(path, mocks) {
  const source = execFileSync('git', ['show', `${sourceCommit}:${path.replace(/^\.\//, '')}`], { cwd: root, encoding: 'utf8' });
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  vm.runInThisContext('(function(exports,require,process){'+js+'\n})')(exports, key => key in mocks ? mocks[key] : require(key), { env: {} });
  return exports;
}
const pnl = compile('./src/lib/trading/recorded-pnl.ts', {});
const { readPaperTrades, summarizeRecordedTrades } = compile('./src/lib/trading/recorded-performance.ts', { './recorded-pnl.ts': pnl });
const asOf = Date.parse('2026-10-11T12:00:00Z');
const rows = Array.from({ length: 120 }, (_, i) => ({ id: String(i).padStart(4, '0'), user_id: 'owner', is_paper_trade: true,
  pair: 'BTC/USDT', side: 'buy', strategy: 'momentum', status: 'closed', quantity: 1, quote_amount: 100,
  entry_price: 100, exit_price: 110, pnl: 10, fees: 2, stop_loss: 95, take_profit: 110, exchange: 'paper',
  created_at: '2026-10-01T00:00:00Z', updated_at: '2026-10-11T12:00:00Z', closed_at: '2026-10-11T12:00:00Z' }));
let dbError = false;
const query = { select() { return this; }, eq() { return this; }, order() { return this; },
  limit(n) { return Promise.resolve(dbError ? { data: null, error: { message: 'synthetic DB unavailable' } } : { data: rows.slice(0,n), error: null }); } };
const supabase = { auth: { getUser: async () => ({ data: { user: { id: 'owner' } } }) }, from: () => query };
const route = compile('./src/app/api/paper/trades/route.ts', {
  'next/server': { NextResponse: { json: (body, options) => ({ status: options?.status ?? 200, body }) } },
  '@supabase/ssr': { createServerClient: () => supabase }, 'next/headers': { cookies: async () => ({ getAll: () => [] }) },
});
const old = await route.GET();
assert.equal(old.status, 200); assert.equal(old.body.stats.total, 100); assert.equal(old.body.stats.totalPnl, 1000);
dbError = true;
const failed = await route.GET();
assert.equal(failed.status, 200); assert.equal(failed.body.stats.totalPnl, 0);
let start = 0;
const pages = { select() { return this; }, eq() { return this; }, lte() { return this; }, order() { return this; },
  range(from) { start=from; return this; }, abortSignal() { return Promise.resolve({ data: rows.slice(start,start+37), count: rows.length, error: null }); } };
const complete = await readPaperTrades({ from: () => pages }, 'owner', asOf);
const stats = summarizeRecordedTrades(complete, asOf);
assert.equal(complete.length, 120); assert.equal(stats.grossPnl, 1200); assert.equal(stats.totalFees, 240); assert.equal(stats.totalPnl, 960);
const invalidAccepted = [];
for (const [name, change] of [['negative_quantity',{quantity:-1}],['closure_before_open',{closed_at:'2026-09-01T00:00:00Z'}],['invalid_open_currency',{status:'open',pair:'ETH/EUR'}]]) {
  try { summarizeRecordedTrades([{...rows[0],...change}],asOf); invalidAccepted.push(name); } catch { /* A rejected invalid row is deliberately absent from invalidAccepted. */ }
}
const pdf = compile('./src/lib/reports/weekly-pdf.ts', {});
let pdfError = null;
try { await pdf.generateWeeklyReportPdf({ user_email:'synthetic@example.test',user_name:'Test',period_start:'2026-10-01',period_end:'2026-10-11',total_trades:120,winning_trades:120,losing_trades:0,win_rate_pct:100,total_pnl_eur:960,best_trade:null,worst_trade:null,top_pairs:[],market_regime:'unknown',fear_greed_avg:50,ai_summary:'Test synthétique' }); }
catch(e) { pdfError=e.message; }
assert.match(pdfError, /WinAnsi cannot encode/);
const { runBacktest } = compile('./src/lib/trading/backtest-engine.ts', {
  '../exchange/candle-contract.ts': compile('./src/lib/exchange/candle-contract.ts', {}),
  './backtest-contract.ts': compile('./src/lib/trading/backtest-contract.ts', {}),
  './backtest-position.ts': compile('./src/lib/trading/backtest-position.ts', {}),
  './backtest-stats.ts': compile('./src/lib/trading/backtest-stats.ts', {}),
});
const candles = Array.from({length:52},(_,i)=>({timestamp:1700000000000+i*3600000,open:100,high:i===51?111:101,low:99,close:i===51?110:100,volume:100}));
const backtest = await runBacktest({timeframe:'1h',initial_capital:10000,fee_rate:.001,slippage_pct:0,trailing_stop:false}, candles, {analyze:async()=>({action:'buy',confidence:.8,entry_price:100,stop_loss:95,take_profit:120,reasoning:'synthetic'})});
assert.equal(Math.max(...backtest.drawdown_curve.map(p=>p.value)),0);
assert.ok(backtest.summary.max_drawdown>4);
const evidence = { source:'e3ae5f817bcd1a5d543f09b7da9691e862fcd42e',runtime:process.version,kind:'deterministic source execution with mocked DB/auth; actual pdf-lib',
  input:{positions:120,grossEach:10,feesEach:2}, expected:{total:120,gross:1200,fees:240,net:960},
  publishedGet:{status:old.status,total:old.body.stats.total,pnl:old.body.stats.totalPnl},dbFailure:{status:failed.status,pnl:failed.body.stats.totalPnl},
  existingPr24Helper:{total:complete.length,gross:stats.grossPnl,fees:stats.totalFees,net:stats.totalPnl},invalidAccepted,pdfError, backtestDrawdown:{reported:backtest.summary.max_drawdown,expected:0,finalEquity:backtest.equity_curve.at(-1).value} };
writeFileSync(new URL('./before.json',import.meta.url),JSON.stringify(evidence,null,2)+'\n');
console.log(JSON.stringify(evidence,null,2));
