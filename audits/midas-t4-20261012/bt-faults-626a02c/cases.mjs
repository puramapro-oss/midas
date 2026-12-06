// T4-BT-626. Import has no server, browser, provider or database side effects.
import assert from 'node:assert/strict';
import fixture from '../positive-backtest-c6d1764/fixture.json' with { type: 'json' };
import { historicalFixtureResponse } from '../positive-backtest-c6d1764/history-response.mjs';

export const faultModes = Object.freeze(['malformed', 'incomplete', 'stale', '401', '403', '429', '500', 'timeout']);
export function precondition(condition, capability) {
  if (!condition) throw Object.assign(new Error(`PRECONDITION_NOT_READY: ${capability}`), { code: 'PRECONDITION_NOT_READY' });
}

// T1 connects this ONLY at its existing raw GET /market-fixture/api/v3/klines seam.
// Return the bytes/status/headers unchanged; do not JSON.stringify malformed bytes.
// This never replaces POST /api/backtest/run or supplies a financial result.
export async function backtestFaultResponse(input, init, mode = 'positive') {
  const valid = historicalFixtureResponse(input, init, fixture);
  if (!valid) return null; // caller retains its existing deny policy
  if (mode === 'positive') return valid;
  assert.ok(faultModes.includes(mode), 'Unknown backtest fault');
  if (mode === 'malformed') return new Response('{unfinished', { headers: { 'Content-Type': 'application/json' } });
  if (/^\d+$/.test(mode)) return Response.json({ code: 'SYNTHETIC_HISTORY_FAILURE' }, {
    status: Number(mode), headers: mode === '429' ? { 'Retry-After': '1' } : {},
  });
  if (mode === 'timeout') {
    precondition(init?.signal, 'timeout transport must observe the existing connection AbortSignal');
    return new Promise((resolve, reject) => {
      const abort = () => reject(init.signal.reason);
      if (init.signal.aborted) abort();
      else init.signal.addEventListener('abort', abort, { once: true });
    });
  }
  const rows = await valid.json();
  if (mode === 'incomplete') rows.splice(40, 1);
  if (mode === 'stale') for (const row of rows) { row[0] -= 14400000; row[6] -= 14400000; }
  return Response.json(rows);
}

function requireContext(ctx, upstream = false) {
  precondition(ctx?.page && ctx?.row && typeof ctx?.call === 'function', 'existing authenticated context');
  precondition(typeof ctx.backend?.admin?.query === 'function', 'existing disposable SQL connection');
  precondition(ctx.fixtures && typeof ctx.fixtures === 'object', 'existing fixture state');
  if (upstream) precondition(ctx.fixtures?.btFaults?.version === 1 && Array.isArray(ctx.fixtures.btFaults.reads),
    'T1 must connect fixtures.btFaults {version:1, mode, reads} to backtestFaultResponse at raw GET transport');
}
async function select(page, label, value) {
  await page.getByRole('combobox', { name: label, exact: true }).click();
  await page.getByRole('option', { name: value, exact: true }).click();
}
async function configure(page) {
  precondition(new URL(page.url()).pathname === '/dashboard/backtesting', 'existing Pro backtesting page');
  await page.clock.setFixedTime(new Date(fixture.browser_clock));
  for (const [label, value] of [['Paire', 'BTC/USDT'], ['Période', '1 mois'], ['Stratégie', 'DCA'], ['Stop Loss', '3%'], ['Take Profit', '5%']]) {
    await select(page, label, value);
  }
  await page.getByTestId('capital-input').fill('10000');
}
async function sqlSnapshot(backend) {
  // No writes. Compare the whole disposable paper table, not a valid-looking total.
  return (await backend.admin.query('SELECT id,user_id,status,pnl,fees,closed_at FROM public.trades ORDER BY id')).rows;
}
function assertRecovery(response, request) {
  assert.equal(response.status, 200);
  const b = response.body;
  assert.equal(b.currency, 'USDT'); assert.equal(b.pnl_basis, 'net');
  assert.equal(b.market_data_source, 'binance'); // fixture traverses the real provider adapter
  assert.equal(b.coverage.complete, true); assert.equal(b.coverage.candles, fixture.candles.length);
  assert.equal(b.coverage.first_open_time, Date.parse(request.startDate));
  assert.equal(b.coverage.end_exclusive, Date.parse(request.endDate));
  for (const [key, value] of Object.entries({ symbol: request.pair, strategy: request.strategy, timeframe: request.timeframe,
    initial_capital: request.capital, start_date: request.startDate, end_date: request.endDate,
    stop_loss_pct: request.stopLossPct, take_profit_pct: request.takeProfitPct })) assert.equal(b.result.config[key], value);
  assert.ok(Number.isFinite(b.result.summary.total_pnl));
}

// New upstream failure/recovery only. Existing T8 downstream 401/403/429/500 tests are not replayed.
export async function runBT03UpstreamRecovery(ctx) {
  requireContext(ctx, true);
  const { page, backend, fixtures, row, call } = ctx;
  const { expect } = await import('@playwright/test');
  const original = fixtures.btFaults.mode;
  const before = await sqlSnapshot(backend);
  const report = { state: 'RUNNING', provenance: 'raw synthetic GET faults; real authenticated POST and SQL', cases: [] };
  row.bt03 = report;
  try {
    await configure(page);
    for (const mode of faultModes) {
      const first = fixtures.btFaults.reads.length;
      fixtures.btFaults.mode = mode;
      const pending = page.waitForResponse(r => new URL(r.url()).pathname === '/api/backtest/run' && r.request().method() === 'POST');
      await page.getByTestId('run-backtest-button').click();
      const response = await pending; const body = await response.json();
      assert.equal(response.status(), 503); assert.equal(body.result, undefined);
      const expectedCode = mode === '429' ? 'HISTORY_RATE_LIMITED' : mode === 'timeout' ? 'HISTORY_TIMEOUT' : 'HISTORY_INCOMPLETE';
      assert.equal(body.code, expectedCode);
      await expect(page.getByTestId('backtest-error')).toBeVisible();
      await expect(page.getByTestId('backtesting-page').getByRole('status')).toBeHidden();
      await expect(page.getByTestId('backtest-results')).toBeHidden();
      await expect(page.getByTestId('capital-input')).toHaveValue('10000');
      const reads = fixtures.btFaults.reads.slice(first);
      assert.ok(reads.length > 0 && reads.every(r => r.mode === mode && r.path === '/api/v3/klines'), 'Must reach the raw upstream seam');
      if (mode === '429') {
        assert.equal(body.retry_after_ms, 1000);
        assert.equal(response.headers()['retry-after'], '1');
        // Respect real reader cooldown; no clock jump or reader reset to force recovery.
        await new Promise(resolve => setTimeout(resolve, 1100));
      }
      fixtures.btFaults.mode = 'positive';
      const recovering = page.waitForResponse(r => new URL(r.url()).pathname === '/api/backtest/run' && r.request().method() === 'POST');
      await page.getByTestId('run-backtest-button').click();
      const recovered = await recovering;
      assertRecovery({ status: recovered.status(), body: await recovered.json() }, fixture.request);
      await expect(page.getByTestId('backtesting-page').getByRole('status')).toContainText('Couverture complète');
      await expect(page.getByTestId('backtest-error')).toBeHidden();
      assert.deepEqual(await sqlSnapshot(backend), before);
      report.cases.push({ mode, status: response.status(), code: body.code, upstreamReads: reads, recovery: 200 });
    }
    // Existing authenticated call is retained as a real-route cross-check, not an alternate server.
    assert.equal((await call('/api/paper/trades')).status, 200);
    report.state = 'PASS'; return report;
  } catch (error) { report.state = 'FAIL'; throw error; }
  finally { fixtures.btFaults.mode = original; await page.clock.setSystemTime(new Date()); }
}

// Delay ONLY delivery of the real A JSON to its consumer. Native fetch still executes
// the authenticated POST; only A's AbortSignal is detached to model a transport that
// completes despite cancellation. No fabricated HTTP success/body and no new session.
export async function runBT04LateParameters(ctx) {
  requireContext(ctx);
  const { page, backend, fixtures, row } = ctx;
  const { expect } = await import('@playwright/test');
  const before = await sqlSnapshot(backend);
  const original = fixtures.mode;
  const report = { state: 'RUNNING', provenance: 'real POST A/B; A JSON delivery delayed despite cancellation; same identity', events: [] };
  row.bt04 = report;
  try {
    fixtures.mode = 'positive';
    await configure(page);
    await page.evaluate(() => {
      if (window.__t4BacktestDelivery) throw new Error('T4 delivery seam already installed');
      const originalFetch = window.fetch;
      const state = { events: [], armed: true, originalFetch, release: null };
      window.__t4BacktestDelivery = state;
      window.fetch = async (input, init) => {
        const url = new URL(typeof input === 'string' ? input : input.url ?? String(input), location.href);
        if (!state.armed || url.pathname !== '/api/backtest/run' || init?.method !== 'POST') return originalFetch(input, init);
        state.armed = false;
        const request = JSON.parse(init.body);
        const response = await originalFetch(input, { ...init, signal: undefined });
        const body = await response.clone().json();
        state.events.push({ event: 'A_CAPTURED', status: response.status, request, body });
        const released = new Promise(resolve => { state.release = resolve; });
        const realJson = response.json.bind(response);
        response.json = async () => {
          const json = await realJson(); await released;
          state.events.push({ event: 'A_JSON_DELIVERED', capital: json.result?.config?.initial_capital });
          return json;
        };
        return response;
      };
    });
    await page.getByTestId('run-backtest-button').click();
    await expect.poll(() => page.evaluate(() => window.__t4BacktestDelivery.events.length)).toBe(1);
    await expect(page.getByTestId('capital-input')).toBeDisabled();
    await expect(page.getByTestId('backtest-error')).toContainText('Délai de simulation dépassé', { timeout: 35000 });
    await expect(page.getByTestId('run-backtest-button')).toBeEnabled();
    await page.getByTestId('capital-input').fill('20000');
    const pendingB = page.waitForResponse(r => new URL(r.url()).pathname === '/api/backtest/run' && r.request().method() === 'POST');
    await page.getByTestId('run-backtest-button').click();
    const responseB = await pendingB;
    const bodyB = await responseB.json();
    assertRecovery({ status: responseB.status(), body: bodyB }, { ...fixture.request, capital: 20000 });
    await expect(page.getByTestId('backtest-results')).toBeVisible();
    const bScreen = await page.getByTestId('backtest-results').innerText();
    await page.evaluate(() => {
      const state = window.__t4BacktestDelivery;
      state.events.push({ event: 'B_DISPLAYED', capital: 20000 }); state.release();
    });
    await expect.poll(() => page.evaluate(() => window.__t4BacktestDelivery.events.at(-1)?.event)).toBe('A_JSON_DELIVERED');
    // Observe two browser render turns after delivery, not a cancelled server socket.
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await expect(page.getByTestId('backtest-results')).toHaveText(bScreen, { useInnerText: true });
    await expect(page.getByTestId('backtest-error')).toBeHidden();
    await expect(page.getByTestId('capital-input')).toHaveValue('20000');
    const events = await page.evaluate(() => window.__t4BacktestDelivery.events);
    assert.deepEqual(events.map(e => e.event), ['A_CAPTURED', 'B_DISPLAYED', 'A_JSON_DELIVERED']);
    assertRecovery({ status: events[0].status, body: events[0].body }, fixture.request);
    assert.equal(events[2].capital, 10000);
    assert.deepEqual(await sqlSnapshot(backend), before);
    report.events = events; report.state = 'PASS'; return report;
  } catch (error) { report.state = 'FAIL'; throw error; }
  finally {
    await page.evaluate(() => {
      const state = window.__t4BacktestDelivery;
      if (state) { state.release?.(); window.fetch = state.originalFetch; delete window.__t4BacktestDelivery; }
    });
    fixtures.mode = original; await page.clock.setSystemTime(new Date());
  }
}
