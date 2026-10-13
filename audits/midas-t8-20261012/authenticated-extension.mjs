import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { setTimeout as delay } from 'node:timers/promises';
import path from 'node:path';
import { browserAcceptance as ownerAcceptance } from '/Users/matissdornier/purama/midas/.worktrees/midas-t1-integration-20261012/tests/authenticated/browser-acceptance.mjs';
const require = createRequire('/Users/matissdornier/purama/midas/.worktrees/midas-t1-integration-20261012/package.json');
const { chromium, webkit, devices, expect } = require('@playwright/test');
const base = 'https://127.0.0.1:4612';

export async function browserAcceptance(input) {
  await ownerAcceptance(input);
  await authenticatedExtension(input);
}

export async function authenticatedExtension({ backend, tls, report }) {
  report.independentT8 = [];
  for (const [name, engine] of [['Desktop Chrome', chromium], ['iPhone 14', webkit]]) {
    if (process.env.MIDAS_QA_FOCUS?.startsWith('webkit-') && engine !== webkit) continue;
    const row = { name, checks: [], pageErrors: [], consoleErrors: [], externalRequests: [], failures: [] };
    report.independentT8.push(row);
    const browser = await engine.launch(engine === chromium ? { args: [`--ignore-certificate-errors-spki-list=${tls.spki}`] } : {});
    try {
      row.version = browser.version();
      // WebKit's service-worker fetch bypasses Playwright route interception.
      // Isolate only the delayed transport experiment, explicitly recording this
      // limit; native SW coverage and its failed capture remain separate evidence.
      row.serviceWorkers = process.env.MIDAS_QA_FOCUS === 'webkit-late-isolated' ? 'block' : 'allow';
      const context = await browser.newContext({ ...devices[name], ignoreHTTPSErrors: true, locale: 'fr-FR', serviceWorkers: row.serviceWorkers });
      context.setDefaultTimeout(15000);
      context.setDefaultNavigationTimeout(30000);
      await context.route('**/*', route => {
        const url = new URL(route.request().url());
        if (url.origin === base) return route.continue();
        row.externalRequests.push(url.origin + url.pathname);
        return route.abort();
      });
      const page = await context.newPage();
      page.on('pageerror', error => row.pageErrors.push(error.message));
      page.on('console', message => { if (message.type() === 'error') row.consoleErrors.push(message.text()); });
      row.paperRequests = [];
      page.on('request', request => { const url = new URL(request.url()); if (url.pathname === '/api/paper/trades') row.paperRequests.push(url.pathname + url.search); });
      const call = url => page.evaluate(async url => {
        const response = await fetch(url); return { status: response.status, body: await response.json() };
      }, url);
      const session = async () => {
        const packed = (await context.cookies()).filter(c => /auth-token(?:\.\d+)?$/.test(c.name))
          .sort((a, b) => a.name.localeCompare(b.name)).map(c => c.value).join('');
        assert.ok(packed.startsWith('base64-'), 'A real local session cookie is required');
        return JSON.parse(Buffer.from(packed.slice(7), 'base64url').toString());
      };
      const login = async index => {
        await page.goto(base + '/login?next=/dashboard/paper');
        const refuse = page.getByTestId('cookie-refuse');
        if (index === 0) { await expect(refuse).toBeVisible(); await refuse.click(); }
        await page.getByTestId('email-input').fill(backend.users[index].email);
        await page.getByTestId('password-input').fill(backend.users[index].password);
        await page.getByTestId('login-button').click();
        await expect(page).toHaveURL(base + '/dashboard/paper');
        await expect(page.getByTestId('paper-stat-total')).toHaveText(index ? '2' : '120');
      };
      const check = async (id, body) => {
        if (process.env.MIDAS_QA_FOCUS === 'webkit-late-isolated' && id !== 'A_LATE_AFTER_B_LOGIN') {
          row.checks.push({ id, status: 'NOT_RERUN', reason: 'Only delayed transport experiment; previous results preserved' }); return;
        }
        if (process.env.MIDAS_QA_FOCUS === 'webkit-diagnostics' && !['A_LATE_AFTER_B_LOGIN', 'LAYOUT_KEYBOARD_CONSOLE'].includes(id)) {
          row.checks.push({ id, status: 'NOT_RERUN', reason: 'Unchanged PASS in independent-corrected-report.json' }); return;
        }
        const started = performance.now();
        try { const detail = await body(); row.checks.push({ id, status: 'PASS', detail, elapsedMs: Math.round(performance.now() - started) }); }
        catch (error) {
          row.checks.push({ id, status: 'FAIL', error: error.message, elapsedMs: Math.round(performance.now() - started) }); row.failures.push(id);
          await page.screenshot({ path: path.join(backend.directory, engine.name() + '-' + id + '-failure.png'), fullPage: true });
        }
        console.log('T8_INDEPENDENT_CHECK', name, id, row.checks.at(-1).status);
      };
      await login(0);
      const skip = page.getByRole('button', { name: 'Passer →', exact: true });
      await expect(skip).toBeVisible(); await skip.click();
      const affirmation = page.getByRole('dialog', { name: 'Affirmation du jour' });
      await affirmation.getByRole('button', { name: "J'integre" }).click();
      await check('A_LATE_AFTER_B_LOGIN', async () => {
        await expect(page.locator('[data-testid^="paper-row-"]')).toHaveCount(50);
        let release;
        const released = new Promise(resolve => { release = resolve; });
        let captured;
        const received = new Promise(resolve => { captured = resolve; });
        let held = false;
        let delivery;
        const pattern = '**/api/paper/trades?*';
        const handler = async route => {
          if (held) return route.fallback();
          held = true;
          const response = await route.fetch();
          const body = await response.json();
          captured({ status: response.status(), count: body.stats?.total });
          await released;
          try { await route.fulfill({ response }); delivery = 'fulfilled'; }
          catch { delivery = 'request_already_cancelled'; }
        };
        await context.route(pattern, handler);
        try {
          const next = page.getByRole('button', { name: 'Suivant', exact: true });
          if (process.env.MIDAS_QA_FOCUS?.startsWith('webkit-')) {
            await next.focus(); await expect(next).toBeFocused(); await page.keyboard.press('Enter');
          } else await next.click();
          const capturedValue = await Promise.race([received, delay(15000).then(() => { throw new Error('No actual A pagination response captured'); })]);
          assert.deepEqual(capturedValue, { status: 200, count: 120 });
          await page.getByTestId('user-menu-trigger').click();
          await page.getByTestId('signout-button').click();
          await expect(page).toHaveURL(/\/login/);
          await login(1);
          release();
          await expect.poll(() => delivery).toBeTruthy();
          await expect(page.getByTestId('paper-stat-total')).toHaveText('2');
          await expect(page.getByTestId('paper-stat-pnl')).toHaveText('-24,00 USDT');
          assert.equal((await call('/api/paper/trades')).body.stats.total, 2);
          return { source: 'real A response delayed at browser transport', activation: process.env.MIDAS_QA_FOCUS ? 'keyboard Enter' : 'click', A: 120, B: 2, delivery };
        } finally { release(); await context.unroute(pattern, handler); }
      });
      // A failed prerequisite cannot turn B's assertions into misleading results.
      if (row.failures.includes('A_LATE_AFTER_B_LOGIN')) {
        const current = await call('/api/paper/trades');
        if (current.status === 200 && current.body.stats?.total !== 2) {
          await page.getByTestId('user-menu-trigger').click();
          await page.getByTestId('signout-button').click();
          await expect(page).toHaveURL(/\/login/);
          await login(1);
        } else if (current.status !== 200) await login(1);
      }
      await check('B_UI_API_SQL_EXPORT', async () => {
        const sql = await backend.admin.query("SELECT count(*)::int AS count, sum(CASE WHEN pnl_basis = 'gross' THEN pnl - fees ELSE pnl END)::float8 AS net FROM public.trades WHERE user_id=$1 AND is_paper_trade AND status='closed'", [backend.users[1].id]);
        const expected = sql.rows[0];
        assert.deepEqual(expected, { count: 2, net: -24 });
        const api = await call('/api/paper/trades?user_id=' + backend.users[0].id);
        const exported = await call('/api/export/report?from=2026-10-01&to=2026-10-12');
        assert.equal(api.status, 200); assert.equal(exported.status, 200);
        assert.equal(api.body.stats.total, expected.count); assert.equal(api.body.stats.totalPnl, expected.net);
        assert.equal(exported.body.summary.totalTrades, expected.count); assert.equal(exported.body.summary.netPnl, expected.net);
        await expect(page.getByTestId('paper-stat-total')).toHaveText(String(expected.count));
        await expect(page.getByTestId('paper-stat-pnl')).toHaveText('-24,00 USDT');
        return { sql: expected, currency: exported.body.scope.currency, forgedAUserIgnored: true };
      });
      await check('SQL_FAILURE_NO_FALSE_ZERO_AND_RECOVERY', async () => {
        await backend.admin.query('REVOKE SELECT ON public.trades FROM authenticated');
        let failed;
        try {
          await page.reload();
          await expect(page.getByRole('alert')).toBeVisible();
          await expect(page.getByTestId('paper-stat-total')).toHaveText('—');
          await expect(page.getByTestId('paper-stat-pnl')).toHaveText('—');
          const api = await call('/api/paper/trades');
          const exported = await call('/api/export/report?from=2026-10-01&to=2026-10-12');
          assert.ok(api.status >= 500, 'SQL failure must not return a false API success');
          assert.ok(exported.status >= 500, 'SQL failure must not return an empty successful export');
          failed = { api: api.status, export: exported.status, ui: 'unavailable_not_zero' };
        } finally { await backend.admin.query('GRANT SELECT ON public.trades TO authenticated'); }
        await page.reload();
        await expect(page.getByTestId('paper-stat-total')).toHaveText('2');
        await expect(page.getByTestId('paper-stat-pnl')).toHaveText('-24,00 USDT');
        assert.equal((await call('/api/export/report?from=2026-10-01&to=2026-10-12')).body.summary.netPnl, -24);
        return { fault: 'temporary least-privilege denial in exclusive disposable SQL', failed, recovered: true };
      });
      await check('REAL_TIME_BROWSER_SESSION_ROTATION', async () => {
        const before = await session();
        const claims = JSON.parse(Buffer.from(before.access_token.split('.')[1], 'base64url'));
        const waitMs = Math.max(0, (claims.exp + 32) * 1000 - Date.now());
        assert.ok(waitMs < 160000, 'Expiry fixture unexpectedly long');
        console.log('T8_REAL_CLOCK_WAIT', name, Math.ceil(waitMs / 1000));
        await delay(waitMs);
        assert.equal((await backend.request('/rest/v1/trades?select=id', { token: before.access_token })).status, 401, 'Old access JWT actually expired');
        const api = await call('/api/paper/trades');
        assert.equal(api.status, 200, 'Real browser session should refresh');
        assert.equal(api.body.stats.total, 2);
        const after = await session();
        const afterClaims = JSON.parse(Buffer.from(after.access_token.split('.')[1], 'base64url'));
        assert.ok(afterClaims.exp > claims.exp, 'Browser has a new real access token');
        await page.reload();
        await expect(page.getByTestId('paper-stat-total')).toHaveText('2');
        return { waitedMs: waitMs, oldToken: 'expired_401', rotation: 'confirmed', api: 200, B: 2, clockMocked: false };
      });
      await check('LAYOUT_KEYBOARD_CONSOLE', async () => {
        const dimensions = await page.evaluate(() => ({ width: innerWidth, scrollWidth: document.documentElement.scrollWidth }));
        row.layout = await page.evaluate(() => ({ width: innerWidth, scrollWidth: document.documentElement.scrollWidth,
          overflowing: [...document.querySelectorAll('body *')].map(el => ({ tag: el.tagName, testId: el.getAttribute('data-testid'),
            class: typeof el.className === 'string' ? el.className : '', right: Math.round(el.getBoundingClientRect().right),
            width: Math.round(el.getBoundingClientRect().width) })).filter(el => el.right > innerWidth + 1).slice(0, 30) }));
        // Start from a visible, named control; assert real keyboard focus and activation.
        const trigger = page.getByTestId('user-menu-trigger');
        await trigger.focus(); await expect(trigger).toBeFocused(); await page.keyboard.press('Enter');
        const logout = page.getByTestId('signout-button'); await expect(logout).toBeVisible();
        await logout.focus(); await expect(logout).toBeFocused();
        await page.screenshot({ path: path.join(backend.directory, engine.name() + '-t8-focus.png'), fullPage: true });
        assert.ok(dimensions.scrollWidth <= dimensions.width + 1, 'Paper page horizontal overflow: ' + JSON.stringify(dimensions));
        assert.deepEqual(row.pageErrors, [], 'No unhandled browser exception');
        assert.deepEqual(row.externalRequests, [], 'No provider access');
        return { dimensions, keyboard: 'named-control focus and Enter', consoleErrorsRecorded: row.consoleErrors.length };
      });
      row.passed = row.failures.length === 0;
      await context.close();
    } finally { await browser.close(); }
  }
  assert.ok(report.independentT8.every(row => row.passed), 'Independent T8 checks failed; see per-check evidence');
}
