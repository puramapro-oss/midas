import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { expect } from '@playwright/test';
import path from 'node:path';
import positiveFixture from '../../audits/midas-t4-20261012/positive-backtest-c6d1764/fixture.json' with { type: 'json' };
import positiveExpected from '../../audits/midas-t4-20261012/positive-backtest-c6d1764/expected.json' with { type: 'json' };
import { runPositiveBacktestOnExistingPage } from '../../audits/midas-t4-20261012/positive-backtest-c6d1764/browser-recipe.mjs';
import { incompleteCloseRegression } from './incomplete-close-regression.mjs';
import { runBT03UpstreamRecovery, runBT04LateParameters } from '../../audits/midas-t4-20261012/bt-faults-626a02c/cases.mjs';
const base = 'https://127.0.0.1:4612';
const round8 = value => Math.round(value * 1e8) / 1e8;

export async function criticalJourneys({ page, backend, fixtures, redis, row, call, barrier }) {
  row.critical = { provenance: 'synthetic raw market transport; real GoTrue/PostgreSQL/Valkey; no provider proof', checks: [] };
  const checks = row.critical.checks;
  const users = [];
  for (const plan of ['pro', 'free']) {
    const credentials = { email: `${row.browser}-${plan}-${randomUUID()}@midas-qa.invalid`, password: randomBytes(24).toString('base64url') };
    const created = await backend.request('/auth/v1/admin/users', { token: backend.serviceKey, body: { ...credentials, email_confirm: true } });
    assert.equal(created.status, 200);
    const id = created.body.id; users.push({ ...credentials, id });
    await backend.admin.query("UPDATE public.profiles SET plan=$2, role='user', onboarding_completed=true WHERE id=$1", [id, plan]);
    await backend.admin.query('INSERT INTO public.trading_settings(user_id) VALUES($1)', [id]);
  }
  async function logout() {
    await page.getByTestId('user-menu-trigger').click();
    await page.getByTestId('signout-button').click(); await expect(page).toHaveURL(/\/login/);
  }
  async function login(user) {
    await page.goto(base + '/login?next=/dashboard/paper');
    await page.getByTestId('email-input').fill(user.email); await page.getByTestId('password-input').fill(user.password);
    await page.getByTestId('login-button').click(); await expect(page).toHaveURL(base + '/dashboard/paper');
    await expect(page.getByTestId('paper-stat-total')).toBeVisible();
  }
  await logout();
  // Use a fully loaded form, as in both successful login paths; URL change
  // alone does not mean the client form has mounted after router logout.
  await page.goto(base + '/login', { waitUntil: 'load' });
  await page.getByTestId('email-input').fill(users[0].email);
  await page.getByTestId('password-input').fill('incorrect-synthetic-password');
  const badPassword = page.waitForResponse(r => r.url().includes('/auth/v1/token'));
  await page.getByTestId('login-button').click(); assert.equal((await badPassword).status(), 400);
  await expect(page.getByTestId('login-error')).toHaveText('Email ou mot de passe incorrect');
  assert.equal((await call('/api/paper/trades')).status, 401); checks.push('real_wrong_password_refused');
  row.critical.anonymous = [];
  for (const endpoint of ['cross-promo', 'gratitude', 'breathing', 'community/buddy', 'golden-hour', 'mentorship', 'community-goals', 'collaborative-missions', 'ceremonies', 'cron/contest-weekly', 'cron/contest-monthly']) {
    const result = await call('/api/' + endpoint);
    row.critical.anonymous.push({ method: 'GET', path: '/api/' + endpoint, status: result.status });
    assert.equal(result.status, 401, endpoint); assert.equal(typeof result.body.error, 'string');
  }
  for (const endpoint of ['cross-promo/click', 'gratitude', 'breathing', 'community/buddy', 'collaborative-missions']) {
    const result = await call('/api/' + endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    row.critical.anonymous.push({ method: 'POST', path: '/api/' + endpoint, status: result.status });
    assert.equal(result.status, 401, endpoint);
  }
  row.critical.redirects = [];
  for (const pathname of ['/dashboard/contest', '/dashboard/challenges', '/dashboard/share', '/dashboard/gratitude', '/dashboard/breathing', '/dashboard/buddies', '/dashboard/stories', '/admin/users', '/admin/contests']) {
    const result = await page.request.get(base + pathname, { maxRedirects: 0 });
    assert.equal(result.status(), 307, pathname);
    const destination = new URL(result.headers().location, base);
    assert.equal(destination.origin, base); assert.equal(destination.pathname, '/login'); assert.equal(destination.searchParams.get('next'), pathname);
    row.critical.redirects.push({ path: pathname, status: result.status(), location: destination.pathname + destination.search });
  }
  checks.push('anonymous_extra_routes_exact_401_and_protected_redirects_no_cron_execution');
  const initialPaperResponse = page.waitForResponse(r => new URL(r.url()).pathname === '/api/paper/trades');
  await login(users[0]);
  const initialPaper = await initialPaperResponse;
  assert.equal(initialPaper.status(), 200, JSON.stringify(await initialPaper.json()));
  await expect(page.getByTestId('paper-stat-total')).toHaveText('0');
  const pro = (await backend.admin.query('SELECT plan,role FROM public.profiles WHERE id=$1', [users[0].id])).rows[0];
  assert.deepEqual(pro, { plan: 'pro', role: 'user' });
  await page.getByTestId('paper-open-toggle').click();
  await page.getByTestId('paper-amount-input').fill('100'); await page.locator('#paper-stop').fill('2'); await page.locator('#paper-target').fill('5');
  const openedResponse = page.waitForResponse(r => new URL(r.url()).pathname === '/api/paper/trades' && r.request().method() === 'POST');
  await page.getByTestId('paper-open-submit').click();
  const response = await openedResponse; const intent = response.request().postDataJSON(); const receipt = await response.json();
  row.critical.open = { status: response.status(), receipt, intent };
  assert.equal(response.status(), 201, JSON.stringify(receipt)); assert.equal(receipt.audit_status, 'recorded');
  const quantity = Math.trunc(100 / 100.05 * 1e8) / 1e8;
  const entryFee = round8(round8(quantity * 100.05) * .001);
  assert.equal(receipt.executed_price, 100.05); assert.equal(receipt.executed_quantity, quantity); assert.equal(receipt.fees, entryFee);
  const sql = async () => (await backend.admin.query('SELECT * FROM public.trades WHERE id=$1 AND user_id=$2', [receipt.trade_id, users[0].id])).rows[0];
  assert.equal(Number((await sql()).quantity), quantity);
  assert.equal((await backend.admin.query('SELECT count(*)::int AS n FROM public.trade_execution_intents WHERE user_id=$1 AND idempotency_key=$2 AND status=\'confirmed\'', [users[0].id, intent.operation_id])).rows[0].n, 1);
  assert.equal((await backend.admin.query("SELECT count(*)::int AS n FROM public.trade_audit_logs WHERE user_id=$1 AND details->>'operation_id'=$2", [users[0].id, intent.operation_id])).rows[0].n, 1);
  const post = (url, body) => call(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  fixtures.mode = 'outage';
  const replay = await post('/api/paper/trades', intent); assert.equal(replay.status, 200); assert.equal(replay.body.trade_id, receipt.trade_id); assert.equal(replay.body.replayed, true);
  assert.equal((await post('/api/paper/trades', { ...intent, quoteAmount: 101 })).status, 409);
  fixtures.mode = 'available';
  const both = await Promise.all([post('/api/paper/trades', intent), post('/api/paper/trades', intent)]);
  assert.deepEqual(both.map(r => r.status), [200, 200]); checks.push('paper_ui_http_sql_audit_receipt_independent_amounts', 'duplicate_uuid_replay_without_quote_no_duplicate');
  await expect(page.getByTestId('paper-close-' + receipt.trade_id)).toBeVisible();
  row.critical.incompleteClose = await incompleteCloseRegression({ page, fixtures, barrier, tradeId: receipt.trade_id, sql });
  checks.push('incomplete_http200_close_unknown_no_toast_sql_open_authenticated_reread');
  await page.goto(base + '/dashboard/paper');
  await expect(page.getByTestId('paper-close-' + receipt.trade_id)).toBeDisabled();
  await expect(page.getByTestId('paper-reconcile-' + receipt.trade_id)).toBeEnabled();
  const closedResponse = page.waitForResponse(r => r.url().endsWith('/' + receipt.trade_id + '/close'));
  await page.getByTestId('paper-reconcile-' + receipt.trade_id).click();
  assert.equal((await closedResponse).status(), 200);
  await expect(page.getByText('Clôture simulée confirmée.', { exact: false })).toBeVisible();
  const closed = await sql(); const gross = round8((100 - 100.05) * quantity); const fees = round8(entryFee + round8(100 * quantity * .001));
  assert.equal(closed.status, 'closed'); assert.equal(Number(closed.pnl), gross); assert.equal(Number(closed.fees), fees);
  fixtures.mode = 'outage';
  const closeReplay = await post(`/api/paper/trades/${receipt.trade_id}/close`, {}); assert.equal(closeReplay.status, 200); assert.equal(closeReplay.body.replayed, true);
  fixtures.mode = 'available';
  assert.equal(Number((await sql()).fees), fees);
  const report = await call('/api/export/report'); assert.equal(report.status, 200); assert.ok(Math.abs(report.body.summary.netPnl - (gross - fees)) < 1e-8);
  checks.push('close_ui_sql_net_export_once_and_replay');
  const count = async () => (await backend.admin.query('SELECT count(*)::int AS n FROM public.trades WHERE user_id=$1', [users[0].id])).rows[0].n;
  let before = await count();
  for (const mode of ['stale', 'outage', 'incomplete']) {
    fixtures.mode = mode;
    const rejected = await post('/api/paper/trades', { ...intent, operation_id: randomUUID(), pair: 'ETH/USDT' });
    assert.equal(rejected.status, 409, mode + JSON.stringify(rejected)); assert.equal(rejected.body.state, 'not_executed'); assert.equal(await count(), before);
  }
  fixtures.mode = 'available'; checks.push('stale_quote_outage_incomplete_crash_history_no_sql_mutation');
  const rejectedIntent = { ...intent, operation_id: randomUUID(), pair: 'ETH/USDT' };
  await backend.admin.query("UPDATE public.system_settings SET trading_halted=true,halted_reason='Synthetic local halt' WHERE id=1");
  try { assert.equal((await post('/api/paper/trades', rejectedIntent)).status, 409); }
  finally { await backend.admin.query('UPDATE public.system_settings SET trading_halted=false,halted_reason=NULL WHERE id=1'); }
  assert.equal((await post('/api/paper/trades', { ...rejectedIntent, operation_id: randomUUID(), quoteAmount: 1_000_000 })).status, 409);
  const accountLock = 'midas:decision-lock:' + users[0].id;
  assert.equal(await redis.command(['SET', accountLock, '1', 'NX', 'EX', '20']), 'OK');
  try { assert.equal((await post('/api/paper/trades', { ...rejectedIntent, operation_id: randomUUID() })).status, 409); }
  finally { await redis.command(['DEL', accountLock]); }
  assert.equal(await count(), before); checks.push('kill_switch_risk_limit_account_lock_refuse_without_trade');
  await page.goto(base + '/dashboard/paper');
  await page.getByTestId('paper-open-toggle').click();
  await page.getByRole('combobox', { name: 'Paire' }).click(); await page.getByRole('option', { name: 'ETH/USDT', exact: true }).click();
  await page.getByTestId('paper-amount-input').fill('100'); await page.locator('#paper-stop').fill('2'); await page.locator('#paper-target').fill('5');
  const lostOpen = barrier.arm('POST', '/api/paper/trades', 'drop');
  await page.getByTestId('paper-open-submit').click(); const lostReceipt = await lostOpen.held;
  assert.equal(lostReceipt.status, 201); assert.equal(await count(), before + 1);
  await expect(page.getByTestId('paper-open-form').getByRole('alert')).toContainText('Ouverture non confirmée');
  await expect(page.getByTestId('paper-amount-input')).toBeDisabled();
  fixtures.mode = 'outage';
  const recovery = page.waitForResponse(r => r.url().endsWith('/api/paper/trades') && r.request().method() === 'POST');
  await page.getByTestId('paper-open-submit').click(); const recovered = await recovery;
  assert.equal(recovered.status(), 200); assert.equal((await recovered.json()).trade_id, lostReceipt.body.trade_id);
  assert.equal(await count(), before + 1); before++;
  fixtures.mode = 'available';
  const lostClose = barrier.arm('POST', `/api/paper/trades/${lostReceipt.body.trade_id}/close`, 'drop');
  await page.getByTestId('paper-close-' + lostReceipt.body.trade_id).click(); assert.equal((await lostClose.held).status, 200);
  await expect(page.getByTestId('paper-page').getByRole('alert')).toContainText('Clôture non confirmée');
  const committed = (await backend.admin.query('SELECT status,fees,pnl FROM public.trades WHERE id=$1', [lostReceipt.body.trade_id])).rows[0];
  assert.equal(committed.status, 'closed');
  fixtures.mode = 'outage';
  const closingReplay = await post(`/api/paper/trades/${lostReceipt.body.trade_id}/close`, {}); assert.equal(closingReplay.status, 200); assert.equal(closingReplay.body.replayed, true);
  assert.deepEqual((await backend.admin.query('SELECT status,fees,pnl FROM public.trades WHERE id=$1', [lostReceipt.body.trade_id])).rows[0], committed);
  await page.getByTestId('paper-refresh').click(); await expect(page.getByTestId('paper-stat-total')).toHaveText('2');
  fixtures.mode = 'available'; checks.push('lost_open_response_after_commit_ui_stable_uuid_recovery', 'lost_close_response_after_commit_sql_once_recovery');
  // The server's Redis locks really execute; no optimistic lock stub is used.
  assert.ok(redis.stats.commands > 0); assert.equal(await redis.command(['SET', 'qa-lock', 'first', 'NX', 'PX', '5000']), 'OK');
  assert.equal(await redis.command(['SET', 'qa-lock', 'second', 'NX', 'PX', '5000']), null);
  assert.equal(await redis.command(['EVAL', "if redis.call('get',KEYS[1]) == ARGV[1] then return redis.call('del',KEYS[1]) else return 0 end", '1', 'qa-lock', 'wrong']), 0);
  assert.equal(await redis.command(['EVAL', "if redis.call('get',KEYS[1]) == ARGV[1] then return redis.call('del',KEYS[1]) else return 0 end", '1', 'qa-lock', 'first']), 1);
  checks.push('real_valkey_set_nx_ttl_compare_delete');
  await page.goto(base + '/dashboard/backtesting');
  await expect(page.getByTestId('upgrade-prompt')).toBeHidden();
  await page.getByRole('combobox', { name: 'Période' }).click(); await page.getByRole('option', { name: '3 mois', exact: true }).click();
  const historyStart = fixtures.reads.length;
  const backtestResponse = page.waitForResponse(r => r.url().endsWith('/api/backtest/run'));
  await page.getByTestId('run-backtest-button').click(); const btResponse = await backtestResponse; const backtest = await btResponse.json();
  row.critical.backtest = { status: btResponse.status(), body: backtest };
  assert.equal(btResponse.status(), 200, JSON.stringify(backtest)); assert.equal(backtest.coverage.complete, true);
  assert.ok(backtest.coverage.candles >= 539 && backtest.coverage.candles <= 540); assert.equal(backtest.result.summary.total_trades, 0);
  assert.equal(backtest.result.summary.total_pnl, 0);
  await expect(page.getByRole('status')).toContainText('Couverture complète');
  const pages = fixtures.reads.slice(historyStart).filter(r => r.path.endsWith('/klines'));
  assert.equal(pages.length, 3); assert.equal(Number(new URLSearchParams(pages[0].query).get('limit')), 1000);
  assert.equal(await count(), before); checks.push('ordinary_pro_ui_backtest_three_pages_zero_trade_oracle_no_sql_mutation');
  fixtures.mode = 'incomplete';
  const incomplete = await post('/api/backtest/run', btResponse.request().postDataJSON()); assert.equal(incomplete.status, 503); assert.equal(incomplete.body.code, 'HISTORY_INCOMPLETE');
  fixtures.mode = 'available'; checks.push('backtest_partial_history_refused');
  // WebKit may not expose service-worker requests as page request events.
  // Count actual upstream responses at the native proxy, on both engines.
  const requestsBefore = barrier.requests.length;
  const delayedBacktest = barrier.arm('POST', '/api/backtest/run');
  await page.getByTestId('run-backtest-button').click();
  assert.equal((await delayedBacktest.held).status, 200);
  await expect(page.getByTestId('run-backtest-button')).toBeDisabled();
  await expect(page.getByTestId('capital-input')).toBeDisabled();
  // Native DOM click on a disabled button must not dispatch another mutation.
  await page.getByTestId('run-backtest-button').evaluate(button => button.click());
  assert.equal(barrier.requests.length - requestsBefore, 1);
  await expect(page.getByTestId('backtest-error')).toContainText('Délai de simulation dépassé', { timeout: 35000 });
  assert.equal(barrier.requests.length - requestsBefore, 1);
  await expect(page.getByTestId('capital-input')).toHaveValue('10000');
  delayedBacktest.release();
  await expect(page.getByTestId('backtesting-page').getByRole('status')).toBeHidden();
  const afterTimeout = page.waitForResponse(r => r.url().endsWith('/api/backtest/run'));
  await page.getByTestId('run-backtest-button').click(); assert.equal((await afterTimeout).status(), 200);
  await expect(page.getByTestId('backtesting-page').getByRole('status')).toContainText('Couverture complète');
  checks.push('backtest_native_timeout_parameters_preserved_disabled_double_action_recovery');
  fixtures.mode = 'positive';
  try {
    row.critical.positiveBacktest = await runPositiveBacktestOnExistingPage(page, expect, positiveFixture, positiveExpected);
    assert.equal(await count(), before, 'Backtest does not create paper trades');
    await page.screenshot({ path: path.join(backend.directory, row.browser + '-positive-backtest.png'), fullPage: true });
    checks.push('positive_dca_ui_real_api_independent_t4_oracle_316_17016667_no_paper_mutation');
  } finally { fixtures.mode = 'available'; await page.clock.setSystemTime(new Date()); }
  await runBT03UpstreamRecovery({ page, backend, fixtures, row, call });
  await runBT04LateParameters({ page, backend, fixtures, row, call });
  await page.goto(base + '/dashboard/backtesting');
  const accountBacktest = barrier.arm('POST', '/api/backtest/run');
  await page.getByTestId('run-backtest-button').click(); assert.equal((await accountBacktest.held).status, 200);
  await logout(); await login(users[1]); accountBacktest.release();
  await page.goto(base + '/dashboard/backtesting');
  await expect(page.getByTestId('upgrade-prompt')).toBeVisible();
  await expect(page.getByTestId('backtesting-page').getByRole('status')).toBeHidden();
  checks.push('backtest_old_pro_response_not_displayed_after_free_login');
  assert.equal((await call('/api/paper/trades?user_id=' + users[0].id)).body.stats.total, 0);
  assert.equal((await post(`/api/paper/trades/${receipt.trade_id}/close`, {})).status, 503);
  assert.equal((await post('/api/backtest/run', btResponse.request().postDataJSON())).status, 403);
  assert.equal((await call('/api/trade/history')).status, 403);
  assert.equal(await count(), before); checks.push('foreign_paper_refused_free_backtest_403_niyama_403');
  row.critical.passed = true;
  await logout();
}
