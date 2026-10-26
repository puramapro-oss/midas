import assert from 'node:assert/strict';
import { chromium, webkit, devices, expect } from '@playwright/test';
const base = 'https://127.0.0.1:4612';

export async function browserAcceptance({ backend, tls, report }) {
  report.scope = 'THREE_MODES_DELTA_ONLY_NOT_FULL_ACCEPTANCE';
  for (const [name, engine] of [['Desktop Chrome', chromium], ['iPhone 14', webkit]]) {
    const row = { name, pageErrors: [], externalRequests: [], checks: [] };
    report.projects.push(row);
    // Reuse the two installed, matching revisions even though their cache roots
    // differ. No download, sandbox flag or fabricated Auth success.
    const browser = await engine.launch(engine === chromium ? {
      executablePath: '/Users/matissdornier/Library/Caches/ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-mac-arm64/chrome-headless-shell',
      args: [`--ignore-certificate-errors-spki-list=${tls.spki}`],
    } : { executablePath: '/private/tmp/midas-t01-playwright-1.62.1/webkit-2336/pw_run.sh' });
    try {
      const context = await browser.newContext({ ...devices[name], ignoreHTTPSErrors: true, locale: 'fr-FR' });
      await context.route('**/*', route => {
        if (new URL(route.request().url()).origin === base) return route.continue();
        row.externalRequests.push(new URL(route.request().url()).origin); return route.abort();
      });
      const page = await context.newPage();
      page.on('pageerror', error => row.pageErrors.push(error.message));
      const call = (url, options) => page.evaluate(async ({ url, options }) => {
        const response = await fetch(url, options);
        const text = await response.text();
        return { status: response.status, cache: response.headers.get('cache-control'), body: text ? JSON.parse(text) : null };
      }, { url, options });
      await page.goto(base + '/dashboard/modes');
      await expect(page).toHaveURL(/\/login\?/);
      assert.equal((await call('/api/midas-modes')).status, 401);
      row.checks.push('anonymous page redirects; API denies');
      await page.goto(base + '/login?next=/dashboard/modes');
      await page.getByTestId('cookie-refuse').click();
      await page.getByTestId('email-input').fill(backend.users[0].email);
      await page.getByTestId('password-input').fill(backend.users[0].password);
      await page.getByTestId('login-button').click();
      await expect(page).toHaveURL(base + '/dashboard/modes', { timeout: 30000 });
      await expect(page.getByRole('heading', { name: 'Modes MIDAS', exact: true })).toBeVisible();
      // Existing first-visit dialogs must be dismissed through their real UI.
      await page.getByRole('button', { name: 'Passer →', exact: true }).click();
      await page.getByRole('dialog', { name: 'Affirmation du jour' }).getByRole('button', { name: "J'integre" }).click();
      await expect(page.getByRole('dialog', { name: 'Cadeau quotidien' })).toBeHidden();
      row.checks.push('real isolated Auth login reaches modes page');
      await expect(page.getByRole('radio')).toHaveCount(3);
      for (const mode of ['Autonome', 'Jev + Grok Crypto', 'Multi-IA Comparatif']) {
        await page.getByRole('radio', { name: mode, exact: true }).check();
        await expect(page.getByRole('heading', { name: mode, exact: true })).toBeVisible();
        await expect(page.locator('#midas-mode-result')).toContainText('Indisponible');
        await expect(page.locator('#midas-mode-result button')).toHaveCount(0);
      }
      const receipt = await call('/api/midas-modes?ownerId=foreign&mode=autonomous');
      assert.equal(receipt.status, 200); assert.match(receipt.cache, /private.*no-store/);
      assert.equal(receipt.body.orderAuthority, false);
      assert.equal(receipt.body.modes.length, 3);
      assert.ok(receipt.body.modes.every(mode => mode.market === null && mode.receipt.rows.length === 0));
      assert.equal((await call('/api/midas-modes', { method: 'POST' })).status, 405);
      row.checks.push('three modes selectable; no invented results or mutation endpoint; no-store');
      row.layout = [];
      for (const width of [320, 390, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        const modesLink = page.getByTestId(width < 768 ? 'bottomnav-modes' : 'sidebar-modes');
        await expect(modesLink).toBeVisible();
        await expect(modesLink).toHaveAttribute('href', '/dashboard/modes');
        await expect(modesLink).toHaveAttribute('aria-current', 'page');
        await modesLink.click();
        await expect(page.getByRole('heading', { name: 'Modes MIDAS', exact: true })).toBeVisible();
        if (width < 768) {
          const links = await page.getByTestId('bottom-nav').locator('a').evaluateAll(elements => elements.map(element => {
            const box = element.getBoundingClientRect();
            return { x: box.x, right: box.right, width: box.width, height: box.height, label: element.getAttribute('aria-label') };
          }));
          assert.equal(links.length, 6);
          assert.ok(links.every((link, index) => link.width >= 44 && link.height >= 44 && link.label &&
            link.x >= 0 && link.right <= width && (index === 0 || link.x >= links[index - 1].right - 0.5)), JSON.stringify(links));
        }
        const layout = await page.evaluate(() => ({ viewport: innerWidth, document: document.documentElement.scrollWidth }));
        assert.ok(layout.document <= layout.viewport, JSON.stringify(layout)); row.layout.push(layout);
      }
      await page.getByRole('radio', { name: 'Autonome', exact: true }).focus();
      await page.keyboard.press('ArrowRight');
      await expect(page.getByRole('radio', { name: 'Jev + Grok Crypto', exact: true })).toBeChecked();
      await expect(page.locator('#midas-mode-result')).toContainText('Guide Jev exact');
      row.checks.push('keyboard radio navigation and responsive layout');
      assert.deepEqual(row.pageErrors, []); assert.deepEqual(row.externalRequests, []);
      row.passed = true;
    } finally { await browser.close(); }
  }
}
