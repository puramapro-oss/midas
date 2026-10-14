// Independent T8 assertions. Product and T1 harness files remain immutable.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { randomUUID, randomBytes } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import path from 'node:path';
const require = createRequire('/Users/matissdornier/purama/midas/.worktrees/midas-t1-integration-20261012/package.json');
const { chromium, webkit, devices, expect } = require('@playwright/test');
const base = 'https://127.0.0.1:4612';

export async function browserAcceptance({ backend, tls, report, fixtures, barrier }) {
  report.independentT8 = [];
  const originalIntercept = barrier.intercept.bind(barrier);
  const originalArm = barrier.arm.bind(barrier);
  barrier.arm = (...args) => {
    const armed = originalArm(...args);
    // Awaiters still receive the rejection. Register immediately so a failed
    // UI action cannot leave an unhandled rejection bypassing runner cleanup.
    armed.held.catch(() => {});
    return armed;
  };
  let fault;
  const finishes = [];
  // Only error/malformation transport injection. The original application must
  // already have REFUSED the mutation; this never fabricates a successful trade.
  barrier.intercept = (request, response, upstream, headers) => {
    if (fault && request.method === 'POST' && request.url === fault.path) {
      const injected = fault; fault = undefined;
      const chunks = [];
      upstream.on('data', chunk => chunks.push(chunk));
      upstream.on('end', () => {
        injected.observation = { upstreamStatus: upstream.statusCode, injectedStatus: injected.status,
          provenance: 'synthetic downstream corruption after real application refusal', path: request.url };
        const safe = { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' };
        response.writeHead(injected.status, safe).end(injected.body);
      });
      return true;
    }
    const handled = originalIntercept(request, response, upstream, headers);
    if (handled) response.once('finish', () => finishes.push({ path: request.url, at: new Date().toISOString() }));
    return handled;
  };
  for (const [name, engine] of [['Desktop Chrome', chromium], ['iPhone 14', webkit]]) {
    if (process.env.MIDAS_T8_PROJECT && process.env.MIDAS_T8_PROJECT !== name) continue;
    const row = { name, checks: [], pageErrors: [], consoleErrors: [], externalRequests: [], transportFaults: [], authTimeline: [] };
    report.independentT8.push(row);
    const browser = await engine.launch(engine === chromium ? { args: [`--ignore-certificate-errors-spki-list=${tls.spki}`] } : {});
    try {
      const context = await browser.newContext({ ...devices[name], ignoreHTTPSErrors: true, locale: 'fr-FR', serviceWorkers: 'allow' });
      context.setDefaultTimeout(15000);
      await context.route('**/*', route => {
        const url = new URL(route.request().url());
        if (url.origin === base) return route.continue();
        row.externalRequests.push(url.origin + url.pathname); return route.abort();
      });
      const page = await context.newPage();
      page.on('pageerror', error => row.pageErrors.push(error.message));
      page.on('console', message => { if (message.type() === 'error') row.consoleErrors.push(message.text()); });
      // Status/path/time only: never record credentials, bodies, cookie values or headers.
      page.on('response', response => {
        const url = new URL(response.url());
        if (url.pathname.startsWith('/auth/') || response.status() === 401 || response.status() === 403)
          row.authTimeline.push({ at: new Date().toISOString(), path: url.pathname, method: response.request().method(), status: response.status() });
      });
      const call = (url, options) => page.evaluate(async ({ url, options }) => {
        const r = await fetch(url, options); return { status: r.status, body: await r.json() };
      }, { url, options });
      const check = async (id, body) => {
        if (process.env.MIDAS_T8_FOCUS === 'mutations' && /^(PAPER_UI_ERROR|BACKTEST_UI_ERROR)/.test(id)) return;
        const start = performance.now();
        try { row.checks.push({ id, status: 'PASS', detail: await body(), elapsedMs: Math.round(performance.now() - start) }); }
        catch (error) {
          row.checks.push({ id, status: 'FAIL', error: error.stack, elapsedMs: Math.round(performance.now() - start) });
          row.checks.at(-1).browserState = {
            path: new URL(page.url()).pathname,
            authCookieCount: (await context.cookies()).filter(c => /auth-token(?:\.\d+)?$/.test(c.name)).length,
            expiredMessage: await page.getByText('Session expirée.', { exact: false }).count(),
            visibility: await page.evaluate(() => document.visibilityState),
          };
          await page.screenshot({ path: path.join(backend.directory, engine.name() + '-' + id + '-failure.png'), fullPage: true }).catch(() => {});
        } finally { fixtures.mode = 'available'; fault = undefined; }
        console.log('T8_CHECK', name, id, row.checks.at(-1).status);
      };
      let firstLogin = true;
      const login = async user => {
        await page.goto(base + '/login?next=/dashboard/paper');
        const refuse = page.getByTestId('cookie-refuse');
        if (firstLogin) await expect(refuse).toBeVisible();
        if (await refuse.isVisible()) await refuse.click();
        await page.getByTestId('email-input').fill(user.email); await page.getByTestId('password-input').fill(user.password);
        await page.getByTestId('login-button').click(); await expect(page).toHaveURL(base + '/dashboard/paper');
        await expect(page.getByTestId('paper-stat-total')).not.toHaveText('—');
        const skip = page.getByRole('button', { name: 'Passer →', exact: true });
        if (firstLogin) await expect(skip).toBeVisible();
        if (await skip.isVisible()) await skip.click();
        const affirm = page.getByRole('dialog', { name: 'Affirmation du jour' });
        if (firstLogin) await expect(affirm).toBeVisible();
        if (await affirm.isVisible()) await affirm.getByRole('button', { name: "J'integre" }).click();
        firstLogin = false;
      };
      const logout = async () => {
        await page.getByTestId('user-menu-trigger').click(); await page.getByTestId('signout-button').click();
        await expect(page).toHaveURL(/\/login/);
      };
      const prepare = async (pair = 'BTC/USDT') => {
        await page.goto(base + '/dashboard/paper'); await expect(page.getByTestId('paper-stat-total')).not.toHaveText('—');
        await page.getByTestId('paper-open-toggle').click();
        if (pair !== 'BTC/USDT') {
          await page.getByRole('combobox', { name: 'Paire' }).click();
          await page.getByRole('option', { name: pair, exact: true }).click();
        }
        await page.getByTestId('paper-amount-input').fill('100'); await page.locator('#paper-stop').fill('2'); await page.locator('#paper-target').fill('5');
      };
      const cookieSession = async () => {
        const packed = (await context.cookies()).filter(c => /auth-token(?:\.\d+)?$/.test(c.name))
          .sort((a, b) => a.name.localeCompare(b.name)).map(c => c.value).join('');
        assert.ok(packed.startsWith('base64-')); return JSON.parse(Buffer.from(packed.slice(7), 'base64url'));
      };
      const sqlCount = async id => (await backend.admin.query('SELECT count(*)::int AS n FROM public.trades WHERE user_id=$1', [id])).rows[0].n;
      const counts = async (id, op) => (await backend.admin.query(`SELECT
        (SELECT count(*)::int FROM public.trade_execution_intents WHERE user_id=$1 AND idempotency_key=$2::uuid AND status='confirmed') AS intents,
        (SELECT count(*)::int FROM public.trade_audit_logs WHERE user_id=$1 AND details->>'operation_id'=$2::text) AS audits`, [id, op])).rows[0];

      await login(backend.users[0]);
      await check('SW_NATIVE_A_LATE_AFTER_B_STRICT', async () => {
        await page.waitForFunction(() => navigator.serviceWorker.controller?.scriptURL === location.origin + '/sw.js');
        const held = barrier.arm('GET', '/api/paper/trades?offset=50&limit=50');
        let observation;
        try {
          await page.getByRole('button', { name: 'Suivant', exact: true }).click();
          const a = await held.held; assert.equal(a.status, 200); assert.equal(a.body.stats.total, 120);
          observation = barrier.observations.at(-1);
          await logout(); await login(backend.users[1]);
          await page.evaluate(() => {
            window.__t8Leaks = [];
            new MutationObserver(() => {
              const total = document.querySelector('[data-testid="paper-stat-total"]')?.textContent;
              const pnl = document.querySelector('[data-testid="paper-stat-pnl"]')?.textContent;
              if (total === '120' || pnl?.includes('960,00')) window.__t8Leaks.push({ total, pnl });
            }).observe(document.body, { subtree: true, childList: true, characterData: true });
          });
          held.release(); await expect.poll(() => observation.outcome).not.toBe('HELD');
          assert.equal(observation.outcome, 'DELIVERED_AFTER_RELEASE', 'Cancellation alone is not late delivery proof');
          await expect.poll(() => finishes.some(x => x.path === observation.path)).toBe(true);
          await delay(500);
          await expect(page.getByTestId('paper-stat-total')).toHaveText('2');
          await expect(page.getByTestId('paper-stat-pnl')).toHaveText('-24,00 USDT');
          const b = await call('/api/paper/trades'); assert.equal(b.status, 200); assert.equal(b.body.stats.total, 2);
          assert.deepEqual(await page.evaluate(() => window.__t8Leaks), []);
          assert.equal(await page.evaluate(() => navigator.serviceWorker.controller?.scriptURL), base + '/sw.js');
          const cache = await page.evaluate(async () => {
            const urls = []; for (const key of await caches.keys()) for (const r of await (await caches.open(key)).keys())
              if (/^\/(api|auth|rest)\//.test(new URL(r.url).pathname)) urls.push(new URL(r.url).pathname);
            return urls;
          });
          assert.deepEqual(cache, []);
          return { A: 120, B: 2, netB: -24, outcome: observation.outcome, responseFinish: true,
            deliveryLimit: 'server response finish plus native SW and DOM; no browser body acknowledgement', privateCache: cache };
        } finally { held.release(); }
      });
      await logout();
      const credentials = { email: `t8-${engine.name()}-${randomUUID()}@midas-qa.invalid`, password: randomBytes(24).toString('base64url') };
      const created = await backend.request('/auth/v1/admin/users', { token: backend.serviceKey, body: { ...credentials, email_confirm: true } });
      assert.equal(created.status, 200); const user = { ...credentials, id: created.body.id };
      await backend.admin.query("UPDATE public.profiles SET plan='pro',role='user',onboarding_completed=true WHERE id=$1", [user.id]);
      await backend.admin.query('INSERT INTO public.trading_settings(user_id) VALUES($1)', [user.id]);
      await login(user);
      for (const status of [401, 403, 429, 500, 'malformed']) await check('PAPER_UI_ERROR_' + status, async () => {
        await prepare(); fixtures.mode = 'outage';
        const injected = { path: '/api/paper/trades', status: status === 'malformed' ? 200 : status,
          body: status === 'malformed' ? '{' : JSON.stringify({ error: 'T8 synthetic transport refusal' }) };
        fault = injected;
        const sent = page.waitForRequest(r => r.method() === 'POST' && r.url().endsWith('/api/paper/trades'));
        await page.getByTestId('paper-open-submit').click(); const intent = (await sent).postDataJSON();
        await expect(page.getByTestId('paper-open-form').getByRole('alert')).toContainText('Ouverture non confirmée');
        await expect(page.getByTestId('paper-amount-input')).toBeDisabled();
        assert.ok(injected.observation.upstreamStatus >= 400); assert.equal(await sqlCount(user.id), 0);
        const retry = page.waitForRequest(r => r.method() === 'POST' && r.url().endsWith('/api/paper/trades'));
        await page.getByTestId('paper-open-submit').click(); assert.deepEqual((await retry).postDataJSON(), intent);
        await expect(page.getByTestId('paper-open-form').getByRole('alert')).toContainText('Position non ouverte');
        await expect(page.getByTestId('paper-amount-input')).toBeEnabled();
        row.transportFaults.push(injected.observation);
        return { ...injected.observation, stableIntent: true, trades: 0, recovery: 'real explicit no-execution receipt' };
      });
      for (const status of [401, 403, 429, 500, 'malformed']) await check('BACKTEST_UI_ERROR_' + status, async () => {
        await page.goto(base + '/dashboard/backtesting'); fixtures.mode = 'incomplete';
        const injected = { path: '/api/backtest/run', status: status === 'malformed' ? 200 : status,
          body: status === 'malformed' ? '{"success":true}' : JSON.stringify({ error: status === 401 ? 'Non autorise' : status === 429 ? 'Trop de requêtes, réessaie dans un instant.' : 'T8 synthetic transport refusal' }) };
        fault = injected; await page.getByTestId('run-backtest-button').click();
        await expect(page.getByTestId('backtest-error')).toBeVisible();
        await expect(page.getByTestId('backtesting-page').getByRole('status')).toBeHidden();
        await expect(page.getByTestId('capital-input')).toHaveValue('10000');
        assert.ok(injected.observation.upstreamStatus >= 400); assert.equal(await sqlCount(user.id), 0);
        row.transportFaults.push(injected.observation); return injected.observation;
      });
      let tradeId; let completeCloseReceipt;
      await check('PAPER_OPEN_COMMITTED_A_TO_B', async () => {
        await prepare(); const held = barrier.arm('POST', '/api/paper/trades');
        try {
          await page.getByTestId('paper-open-submit').click();
          const real = await held.held; const observation = barrier.observations.at(-1);
          const intent = { operation_id: real.body.operation_id, pair: 'BTC/USDT', side: 'buy', quoteAmount: 100, stopLossPct: 2, takeProfitPct: 5 };
          assert.equal(real.status, 201, JSON.stringify(real.body)); tradeId = real.body.trade_id;
          assert.deepEqual(await counts(user.id, intent.operation_id), { intents: 1, audits: 1 });
          await expect(page.getByTestId('paper-open-submit')).toBeDisabled();
          await logout(); await login(backend.users[1]); held.release();
          await expect.poll(() => observation.outcome).not.toBe('HELD'); await delay(300);
          await expect(page.getByTestId('paper-stat-total')).toHaveText('2'); await expect(page.getByTestId('paper-stat-pnl')).toHaveText('-24,00 USDT');
          await expect(page.getByTestId('paper-row-' + tradeId)).toHaveCount(0);
          await expect(page.getByText('Position simulée enregistrée.', { exact: false })).toHaveCount(0);
          assert.equal(await sqlCount(user.id), 1); assert.equal(await sqlCount(backend.users[1].id), 2);
          const exported = await call('/api/export/report'); assert.equal(exported.body.summary.netPnl, -24);
          await logout(); await login(user); await expect(page.getByTestId('paper-row-' + tradeId)).toBeVisible();
          return { accepted: 201, outcome: observation.outcome, confirmedA: 1, unchangedB: 2, recoveredOnLoginA: true };
        } finally { held.release(); }
      });
      if (tradeId) await check('PAPER_CLOSE_COMMITTED_A_TO_B', async () => {
        await page.goto(base + '/dashboard/paper'); const held = barrier.arm('POST', `/api/paper/trades/${tradeId}/close`);
        try {
          await page.getByTestId('paper-close-' + tradeId).click(); const actualClose = await held.held; assert.equal(actualClose.status, 200); completeCloseReceipt = actualClose.body;
          const observation = barrier.observations.at(-1);
          const sql = async () => (await backend.admin.query('SELECT status,fees,pnl FROM public.trades WHERE id=$1', [tradeId])).rows[0];
          const closed = await sql(); assert.equal(closed.status, 'closed');
          await logout(); await login(backend.users[1]); held.release();
          await expect.poll(() => observation.outcome).not.toBe('HELD'); await delay(300);
          await expect(page.getByTestId('paper-stat-total')).toHaveText('2');
          await expect(page.getByText('Clôture simulée confirmée.', { exact: false })).toHaveCount(0);
          assert.deepEqual(await sql(), closed); await logout(); await login(user);
          return { outcome: observation.outcome, sql: closed, unchangedB: 2 };
        } finally { held.release(); }
      });
      await check('PAPER_TIMEOUT_REAL_EXPIRY_REFRESH_RECONCILE', async () => {
        await prepare('ETH/USDT'); const before = await cookieSession();
        const claims = JSON.parse(Buffer.from(before.access_token.split('.')[1], 'base64url'));
        const held = barrier.arm('POST', '/api/paper/trades');
        try {
          await page.getByTestId('paper-open-submit').click();
          const real = await held.held; const observation = barrier.observations.at(-1);
          const intent = { operation_id: real.body.operation_id, pair: 'ETH/USDT', side: 'buy', quoteAmount: 100, stopLossPct: 2, takeProfitPct: 5 }; assert.equal(real.status, 201, JSON.stringify(real.body));
          await expect(page.getByTestId('paper-open-form').getByRole('alert')).toContainText(intent.operation_id, { timeout: 25000 });
          const waitMs = Math.max(0, (claims.exp + 32) * 1000 - Date.now()); assert.ok(waitMs < 160000);
          console.log('T8_REAL_EXPIRY_WAIT', name, Math.ceil(waitMs / 1000)); await delay(waitMs);
          const expiryProbeStatuses = [];
          for (let attempt = 0; attempt < 3; attempt++) {
            const probe = await backend.request('/rest/v1/trades?select=id', { token: before.access_token });
            expiryProbeStatuses.push(probe.status);
            if (probe.status !== 502) break;
            await delay(500);
          }
          row.expiryProbeStatuses = expiryProbeStatuses;
          assert.equal(expiryProbeStatuses.at(-1), 401, 'Bounded read probe must confirm real expiry; 502 never counts as expired');
          assert.notEqual((await cookieSession()).access_token, before.access_token, 'Real browser rotation required');
          held.release(); await expect.poll(() => observation.outcome).not.toBe('HELD');
          fixtures.mode = 'outage';
          const recovered = page.waitForResponse(r => r.request().method() === 'POST' && r.url().endsWith('/api/paper/trades'));
          await page.getByTestId('paper-open-submit').click(); const response = await recovered;
          assert.deepEqual(response.request().postDataJSON(), intent); assert.equal(response.status(), 200);
          assert.equal((await response.json()).trade_id, real.body.trade_id);
          assert.deepEqual(await counts(user.id, intent.operation_id), { intents: 1, audits: 1 });
          return { oldAccessActuallyExpired: true, automaticRefresh: true, uuidPreserved: true, outcome: observation.outcome, intents: 1, audits: 1 };
        } finally { held.release(); }
      });
      await check('PAPER_CLOSE_INCOMPLETE_RECEIPT_MUST_REMAIN_UNKNOWN', async () => {
        if (row.checks.find(c => c.id === 'PAPER_TIMEOUT_REAL_EXPIRY_REFRESH_RECONCILE')?.status === 'FAIL') {
          // Recover the test precondition explicitly; never convert the expiry failure to PASS.
          await login(user);
          row.recoveryAfterExpiryFailure = 'EXPLICIT_UI_LOGIN_BEFORE_INDEPENDENT_CLOSE_ASSERTIONS';
        }
        await page.goto(base + '/dashboard/paper');
        const open = (await backend.admin.query("SELECT id FROM public.trades WHERE user_id=$1 AND status='open' ORDER BY created_at DESC LIMIT 1", [user.id])).rows[0];
        assert.ok(open, 'An actual open trade is needed'); fixtures.mode = 'outage';
        const injected = { path: `/api/paper/trades/${open.id}/close`, status: 200,
          body: JSON.stringify({ trade: { id: open.id, status: 'closed', closed_at: new Date().toISOString() } }) };
        fault = injected;
        await page.getByTestId('paper-close-' + open.id).click();
        await expect.poll(() => injected.observation).toBeTruthy(); assert.ok(injected.observation.upstreamStatus >= 400);
        const confirmed = page.getByText('Clôture simulée confirmée. Actualisation de l’historique…', { exact: true });
        await expect.poll(async () => (await confirmed.count()) > 0 || (await page.getByTestId('paper-page').getByRole('alert').count()) > 0).toBe(true);
        row.incompleteClose = { ...injected.observation, successToast: await confirmed.count() > 0,
          sqlStatus: (await backend.admin.query('SELECT status FROM public.trades WHERE id=$1', [open.id])).rows[0].status };
        assert.equal(row.incompleteClose.sqlStatus, 'open');
        assert.equal(row.incompleteClose.successToast, false, 'Incomplete receipt announced closed although real SQL remains open');
      });
      for (const removed of ['user_id', 'quote_amount', 'fees']) await check('PAPER_CLOSE_RECEIPT_MISSING_' + removed.toUpperCase(), async () => {
        assert.ok(completeCloseReceipt, 'Real complete close receipt required as template');
        const open = (await backend.admin.query("SELECT * FROM public.trades WHERE user_id=$1 AND status='open' ORDER BY created_at DESC LIMIT 1", [user.id])).rows[0];
        assert.ok(open, 'Real open SQL row required');
        await page.goto(base + '/dashboard/paper');
        await expect(page.getByTestId('paper-close-' + open.id)).toBeEnabled();
        const payload = structuredClone(completeCloseReceipt);
        // Keep the real receipt shape. Bind entry fields to this still-open SQL row;
        // terminal fields are deliberately synthetic downstream corruption only.
        for (const key of ['id','user_id','pair','side','quantity','quote_amount','entry_price','created_at']) payload.trade[key] = open[key];
        payload.trade.created_at = new Date(open.created_at).toISOString();
        payload.trade.closed_at = payload.trade.updated_at = new Date().toISOString();
        payload.actions = payload.actions.map(action => ({ ...action, position_id: open.id }));
        delete payload.trade[removed];
        fixtures.mode = 'outage';
        const injected = { path: `/api/paper/trades/${open.id}/close`, status: 200, body: JSON.stringify(payload) };
        fault = injected;
        let posts = 0;
        const countPost = request => { if (request.method() === 'POST' && new URL(request.url()).pathname === injected.path) posts++; };
        page.on('request', countPost);
        try {
          await page.getByTestId('paper-close-' + open.id).click();
          await expect.poll(() => injected.observation?.upstreamStatus).toBe(503);
          await expect(page.getByTestId('paper-page').getByRole('alert')).toContainText('Clôture non confirmée');
          await expect(page.getByText('Clôture simulée confirmée.', { exact: false })).toBeHidden();
          await expect(page.getByTestId('paper-stat-pnl')).toHaveText('—');
          const reread = page.waitForResponse(r => new URL(r.url()).pathname === '/api/paper/trades' && r.request().method() === 'GET');
          await page.getByTestId('paper-refresh').click();
          assert.equal((await reread).status(), 200);
          await expect(page.getByTestId('paper-close-' + open.id)).toBeDisabled();
          const after = (await backend.admin.query('SELECT status,fees,pnl FROM public.trades WHERE id=$1', [open.id])).rows[0];
          assert.deepEqual(after, { status: 'open', fees: open.fees, pnl: open.pnl });
          assert.equal(posts, 1);
          await page.screenshot({ path: path.join(backend.directory, engine.name() + '-missing-' + removed + '.png'), fullPage: true });
          return { ...injected.observation, removed, sql: after, authenticatedReread: 200, mutationBlocked: true, posts };
        } finally { page.off('request', countPost); }
      });
      await check('PAPER_CLOSE_COMPLETE_RECEIPT_UI_API_SQL_EXPORT', async () => {
        const open = (await backend.admin.query("SELECT id FROM public.trades WHERE user_id=$1 AND status='open' ORDER BY created_at DESC LIMIT 1", [user.id])).rows[0];
        assert.ok(open);
        await page.goto(base + '/dashboard/paper');
        await expect(page.getByTestId('paper-close-' + open.id)).toBeEnabled();
        const response = page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === `/api/paper/trades/${open.id}/close`);
        await page.getByTestId('paper-close-' + open.id).click();
        const result = await response; const receipt = await result.json(); assert.equal(result.status(), 200);
        await expect(page.getByText('Clôture simulée confirmée.', { exact: false })).toBeVisible();
        await expect(page.getByTestId('paper-close-' + open.id)).toHaveCount(0);
        const sql = (await backend.admin.query('SELECT status,fees,pnl FROM public.trades WHERE id=$1', [open.id])).rows[0];
        assert.equal(sql.status, 'closed'); assert.equal(Number(sql.fees), Number(receipt.trade.fees)); assert.equal(Number(sql.pnl), Number(receipt.trade.pnl));
        const totals = (await backend.admin.query("SELECT sum(pnl-fees) AS net FROM public.trades WHERE user_id=$1 AND status='closed' AND pnl_basis='gross'", [user.id])).rows[0];
        const exported = await call('/api/export/report'); assert.equal(exported.status, 200);
        assert.ok(Math.abs(exported.body.summary.netPnl - Number(totals.net)) < 1e-8);
        await page.screenshot({ path: path.join(backend.directory, engine.name() + '-complete-receipt.png'), fullPage: true });
        return { httpStatus: 200, sql, exportNet: exported.body.summary.netPnl, sqlNet: Number(totals.net), confirmedToast: true };
      });
      await check('CONSOLE_AND_PROVIDER_BOUNDARY', async () => { assert.deepEqual(row.pageErrors, []); assert.deepEqual(row.externalRequests, []); return { externalRequests: 0, pageErrors: 0 }; });
      await context.close();
    } finally { await browser.close(); }
  }
  report.passed = report.independentT8.every(row => row.checks.every(check => check.status === 'PASS'));
  assert.equal(report.passed, true, 'Independent T8 defects remain; inspect per-scenario results');
}
