import assert from 'node:assert/strict';
import path from 'node:path';
import { chromium, webkit, devices, expect } from '@playwright/test';
import { criticalJourneys } from './critical-journeys.mjs';
import { securityRuntime } from './security-runtime.mjs';
import { paperRuntime } from './paper-runtime.mjs';

const base = 'https://127.0.0.1:4612';
export async function browserAcceptance({ backend, tls, report, fixtures, redis, barrier }) {
  for (const [name, engine] of [['Desktop Chrome', chromium], ['iPhone 14', webkit]]) {
    const row = { name, browser: engine.name(), pageErrors: [], consoleErrors: [], externalRequests: [], responses: [], requestFailures: [], scripts: [], samples: [] };
    report.projects.push(row);
    const browser = await engine.launch(engine === chromium ? { args: [`--ignore-certificate-errors-spki-list=${tls.spki}`] } : {});
    try {
      row.version = browser.version();
      const context = await browser.newContext({ ...devices[name], ignoreHTTPSErrors: true, locale: 'fr-FR' });
      context.setDefaultTimeout(15000);
      context.setDefaultNavigationTimeout(30000);
      console.log('LOCAL_AUTH_BROWSER_START', name);
      // Routing is a safety boundary (no provider requests). Measurements explicitly
      // use disabled HTTP cache; never describe them as warm-cache performance.
      await context.route('**/*', route => {
        const url = new URL(route.request().url());
        if (url.origin === base) return route.continue();
        row.externalRequests.push(url.origin + url.pathname); return route.abort();
      });
      const page = await context.newPage();
      page.on('pageerror', error => row.pageErrors.push(error.message));
      page.on('console', message => { if (message.type() === 'error') row.consoleErrors.push(message.text()); });
      page.on('response', response => {
        const url = new URL(response.url());
        if (response.request().resourceType() === 'script') row.scripts.push({ path: url.pathname, status: response.status(), type: response.headers()['content-type'] });
        if (url.pathname.startsWith('/auth/v1/') || url.pathname.startsWith('/api/')) row.responses.push({ path: url.pathname, status: response.status() });
      });
      page.on('requestfailed', request => row.requestFailures.push({ path: new URL(request.url()).pathname, error: request.failure()?.errorText }));
      const call = (url, options) => page.evaluate(async ({ url, options }) => {
        const response = await fetch(url, options); const text = await response.text();
        return { status: response.status, cache: response.headers.get('cache-control'), body: text ? JSON.parse(text) : null };
      }, { url, options });
      async function login(index) {
        const response = await page.goto(base + '/login?next=/dashboard/paper', { waitUntil: 'load' });
        assert.equal(response.status(), 200, 'Login page HTTP status');
        const refuse = page.getByTestId('cookie-refuse');
        if (index === 0) { await expect(refuse).toBeVisible(); await refuse.click(); }
        await page.getByTestId('email-input').fill(backend.users[index].email);
        await page.getByTestId('password-input').fill(backend.users[index].password);
        await page.getByTestId('login-button').click();
        await expect(page).toHaveURL(base + '/dashboard/paper', { timeout: 30000 });
        await expect(page.getByTestId('paper-stat-total')).toHaveText(index ? '2' : '120', { timeout: 30000 });
      }
      await login(0);
      console.log('LOCAL_AUTH_LOGIN_A_PASS', name);
      // First-visit overlays are real UI: dismiss through visible controls,
      // never inject storage flags or force a click through a modal.
      const skip = page.getByRole('button', { name: 'Passer →', exact: true });
      await expect(skip).toBeVisible(); await skip.click();
      await page.getByRole('dialog', { name: 'Affirmation du jour' }).getByRole('button', { name: "J'integre" }).click();
      const gift = page.getByRole('dialog', { name: 'Cadeau quotidien' });
      assert.equal((await call('/api/daily-gift')).status, 503, 'Unavailable optional gift is not a false success');
      await expect(gift).toBeHidden();
      row.optionalGift = 'unavailable_503_no_reward_claim';
      await expect(page.getByTestId('paper-stat-pnl')).toContainText('960,00 USDT');
      const seen = new Set();
      for (const size of [50, 50, 20]) {
        const rows = page.locator('[data-testid^="paper-row-"]'); await expect(rows).toHaveCount(size);
        for (const id of await rows.evaluateAll(elements => elements.map(element => element.dataset.testid))) { assert.ok(!seen.has(id)); seen.add(id); }
        if (seen.size < 120) await page.getByRole('button', { name: 'Suivant' }).click();
      }
      row.uiPageSizes = [50, 50, 20];
      const a = await call('/api/paper/trades?user_id=' + backend.users[1].id + '&limit=10');
      assert.equal(a.status, 200); assert.equal(a.body.trades.length, 10); assert.equal(a.body.stats.total, 120);
      const exported = await call('/api/export/report?from=2026-10-01&to=2026-10-12');
      assert.equal(exported.status, 200); assert.equal(exported.body.summary.netPnl, 960);
      assert.equal(exported.body.summary.totalTrades, 120); assert.equal(exported.body.scope.currency, 'USDT');
      assert.match(exported.cache, /private.*no-store/);
      assert.equal((await call('/api/export/trades')).status, 403);
      assert.equal((await call('/api/trade/history')).status, 403);
      row.authenticatedApi = { A: 120, net: 960, forgedUserIgnored: true, niyama: 403 };
      const created = await call('/api/entraide/missions', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Synthetic authorized analysis', description: 'A/B permission fixture', minParticipants: 2, maxParticipants: 2 }) });
      assert.equal(created.status, 201); const missionId = created.body.mission.id;
      assert.deepEqual(created.body.mission.participantIds, [backend.users[0].id]);
      await page.screenshot({ path: path.join(backend.directory, engine.name() + '-paper.png'), fullPage: true });
      await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
      row.nativeServiceWorker = await page.evaluate(() => ({ controller: navigator.serviceWorker.controller.scriptURL }));
      const lateA = barrier.arm('GET', '/api/paper/trades?offset=50&limit=50');
      await page.getByRole('button', { name: 'Précédent' }).click();
      const heldA = await lateA.held; assert.equal(heldA.status, 200); assert.equal(heldA.body.stats.total, 120);
      // Real UI logout; refresh token retained only in memory to prove revocation.
      const cookies = await context.cookies();
      const packed = cookies.filter(cookie => /auth-token(?:\.\d+)?$/.test(cookie.name)).sort((a, b) => a.name.localeCompare(b.name)).map(cookie => cookie.value).join('');
      assert.ok(packed.startsWith('base64-'), 'Actual Supabase session cookie');
      const session = JSON.parse(Buffer.from(packed.slice(7), 'base64url').toString('utf8'));
      await page.getByTestId('user-menu-trigger').click();
      const logoutResponse = page.waitForResponse(response => response.url().includes('/auth/v1/logout'));
      await page.getByTestId('signout-button').click();
      assert.equal((await logoutResponse).status(), 204);
      await expect(page).toHaveURL(/\/login/);
      assert.equal((await call('/api/paper/trades')).status, 401);
      assert.equal((await call('/api/entraide/missions')).status, 401);
      const revoked = await backend.request('/auth/v1/token?grant_type=refresh_token', { body: { refresh_token: session.refresh_token } });
      assert.equal(revoked.status, 400); row.uiLogoutRevoked = true;
      await login(1);
      console.log('LOCAL_AUTH_LOGIN_B_PASS', name);
      lateA.release();
      await expect.poll(() => barrier.observations.at(-1)?.outcome).toMatch(/DELIVERED_AFTER_RELEASE|CANCELLED_BEFORE_DELIVERY/);
      row.nativeServiceWorker.lateAOutcome = barrier.observations.at(-1).outcome;
      await expect(page.getByTestId('paper-stat-pnl')).toContainText('24,00 USDT');
      assert.equal((await call('/api/paper/trades')).body.stats.total, 2);
      const privateCache = await page.evaluate(async () => {
        const urls = []; for (const key of await caches.keys()) for (const request of await (await caches.open(key)).keys()) urls.push(new URL(request.url).pathname);
        return urls.filter(url => url.startsWith('/api/') || url.startsWith('/auth/') || url.startsWith('/rest/'));
      });
      assert.deepEqual(privateCache, []); row.nativeServiceWorker.privateCache = privateCache;
      const bReport = await call('/api/export/report?from=2026-10-01&to=2026-10-12');
      assert.equal(bReport.body.summary.netPnl, -24); row.authenticatedApi.B = 2;
      const act = action => call(`/api/entraide/missions/${missionId}/actions`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }) });
      assert.equal((await act('start')).status, 403); assert.equal((await act('cancel')).status, 403);
      const joined = await act('join'); assert.equal(joined.status, 200); assert.equal(joined.body.mission.status, 'prete');
      assert.deepEqual([...joined.body.mission.participantIds].sort(), backend.users.map(user => user.id).sort());
      const missions = await call('/api/entraide/missions'); assert.equal(missions.status, 200);
      assert.equal(missions.body.missions.find(mission => mission.id === missionId).organizer_id, backend.users[0].id);
      row.missionPermissions = { cookieOrganizer: true, anonymous: 401, foreignOrganizer: 403, join: 200, list: 200 };
      // Second visible logout entry point, with only the Auth logout transport
      // unavailable. Never claim server revocation from a failed request.
      await page.goto(base + '/dashboard/settings');
      await expect(page.getByTestId('settings-signout-button')).toBeVisible();
      await context.route('**/auth/v1/logout*', route => route.abort('internetdisconnected'));
      await page.getByTestId('settings-signout-button').click();
      await expect(page).toHaveURL(/\/login/);
      assert.equal((await call('/api/paper/trades')).status, 401);
      assert.equal((await context.cookies()).filter(cookie => /auth-token/.test(cookie.name)).length, 0);
      await context.unroute('**/auth/v1/logout*');
      await login(1);
      row.profileLogoutDuringAuthOutage = { localAccessDenied: true, recoveredByRealLogin: true, serverRevocation: 'NOT_PROVEN_OFFLINE' };
      // Verify actual client navigations, not only direct document requests.
      await page.setViewportSize({ width: 1440, height: 1000 });
      row.shellNavigation = [];
      for (const target of ['/dashboard/alerts', '/dashboard/backtesting', '/dashboard/settings', '/dashboard/paper']) {
        await page.getByTestId('sidebar').locator(`a[href="${target}"]`).click();
        await expect(page).toHaveURL(base + target);
        row.shellNavigation.push(target);
      }
      // The URL changes before the client navigation has rendered. Wait for
      // its real data before starting the separate document/layout checks.
      await expect(page.getByTestId('paper-stat-total')).toHaveText('2');
      row.paperLayout = [];
      for (const width of [320, 390, 1440]) {
        await page.setViewportSize({ width, height: 900 }); await page.goto(base + '/dashboard/paper');
        await expect(page.getByTestId('paper-table')).toBeVisible();
        const region = page.getByRole('region', { name: 'Historique des positions simulées' }); await region.focus();
        const metrics = await page.evaluate(() => ({ viewport: innerWidth, document: document.documentElement.scrollWidth }));
        row.paperLayout.push(metrics); assert.ok(metrics.document <= metrics.viewport, JSON.stringify(metrics));
        if (width === 390) await page.screenshot({ path: path.join(backend.directory, engine.name() + '-paper-390.png'), fullPage: true });
      }
      await page.setViewportSize(devices[name].viewport);
      for (let run = 0; run < 11; run++) {
        const started = performance.now();
        await page.goto(base + '/dashboard/paper', { waitUntil: 'domcontentloaded' });
        await expect(page.getByTestId('paper-stat-total')).toHaveText('2');
        row.samples.push(Math.round(performance.now() - started));
      }
      // Normal links still work after removing speculative viewport preloads.
      await criticalJourneys({ page, backend, fixtures, redis, row, call, barrier });
      await securityRuntime({ page, backend, fixtures, redis, row, call, barrier });
      await paperRuntime({ page, backend, fixtures, redis, row, call, barrier });
      row.loginNavigation = [];
      for (const target of ['/register', '/forgot-password']) {
        await page.goto(base + '/login');
        await page.locator(`a[href="${target}"]`).click();
        await expect(page).toHaveURL(base + target);
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        row.loginNavigation.push(target);
      }
      await page.goto(base);
      await page.locator('a[href="/register"]').first().click();
      await expect(page).toHaveURL(base + '/register');
      for (const target of ['/legal/cgu', '/legal/cgv', '/legal/privacy', '/login']) {
        await page.goto(base + '/register');
        await page.locator(`a[href="${target}"]`).first().click(); await expect(page).toHaveURL(base + target);
      }
      await page.goto(base);
      await page.locator('a[href="/legal/disclaimer"]').first().click();
      await expect(page).toHaveURL(base + '/legal/disclaimer');
      // Exact T8 rapid public navigation repro, still observing every pageerror.
      for (let run = 0; run < 11; run++) {
        await page.goto(base, { waitUntil: 'domcontentloaded' });
        await expect(page.getByRole('heading', { level: 1 })).toContainText('sans ordre réel');
      }
      const sorted = [...row.samples.slice(1)].sort((a, b) => a - b);
      row.performance = { scope: 'same process; HTTP cache disabled by safety routing; emulated device', n: sorted.length,
        firstAfterLoginMs: row.samples[0], p50: sorted[Math.ceil(sorted.length * 0.5) - 1], p95: sorted[Math.ceil(sorted.length * 0.95) - 1], p99: sorted.at(-1) };
      assert.deepEqual(row.pageErrors, [], 'Uncaught browser errors');
      assert.deepEqual(row.externalRequests, [], 'No provider required');
      row.passed = true;
      await context.close();
    } catch (error) {
      for (const page of browser.contexts().flatMap(context => context.pages())) {
        row.failureDocument = await page.evaluate(() => ({ readyState: document.readyState,
          scripts: [...document.scripts].map(script => ({ src: script.src ? new URL(script.src).pathname : null, type: script.type })),
          next: Boolean(window.next), flightChunks: window.__next_f?.length,
          hydrated: Boolean(document.querySelector('form') && Object.keys(document.querySelector('form')).some(key => key.startsWith('__reactProps'))),
        })).catch(() => null);
        await page.screenshot({ path: path.join(backend.directory, engine.name() + '-failure.png'), fullPage: true }).catch(() => {});
      }
      throw error;
    } finally { await browser.close(); }
  }
}
