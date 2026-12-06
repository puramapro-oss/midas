import assert from 'node:assert/strict';
import { chromium, webkit, devices, expect } from '@playwright/test';
import { paperRuntime } from './paper-runtime.mjs';
const base = 'https://127.0.0.1:4612';
export async function browserAcceptance({ backend, tls, report, fixtures, barrier }) {
  report.scope = 'FOCUSED_PAPER_ONLY_NOT_FULL_ACCEPTANCE';
  const paperCaseIds = process.env.MIDAS_LOCAL_PAPER_CASES?.split(',');
  assert.ok(paperCaseIds?.length, 'Explicit focused case IDs required');
  for (const [name, engine] of [['Desktop Chrome', chromium], ['iPhone 14', webkit]]) {
    const row = { name, pageErrors: [], consoleErrors: [], externalRequests: [] };
    report.projects.push(row);
    const browser = await engine.launch(engine === chromium ? { args: [`--ignore-certificate-errors-spki-list=${tls.spki}`] } : {});
    try {
      const context = await browser.newContext({ ...devices[name], ignoreHTTPSErrors: true, locale: 'fr-FR' });
      await context.route('**/*', route => {
        const url = new URL(route.request().url());
        if (url.origin === base) return route.continue();
        row.externalRequests.push(url.origin + url.pathname); return route.abort();
      });
      const page = await context.newPage();
      page.on('pageerror', error => row.pageErrors.push(error.message));
      page.on('console', message => { if (message.type() === 'error') row.consoleErrors.push(message.text()); });
      await page.goto(base + '/login?next=/dashboard/paper', { waitUntil: 'load' });
      await page.getByTestId('cookie-refuse').click();
      await page.getByTestId('email-input').fill(backend.users[0].email);
      await page.getByTestId('password-input').fill(backend.users[0].password);
      await page.getByTestId('login-button').click();
      await expect(page).toHaveURL(base + '/dashboard/paper', { timeout: 30000 });
      await expect(page.getByTestId('paper-stat-total')).toHaveText('120', { timeout: 30000 });
      await page.getByRole('button', { name: 'Passer →', exact: true }).click();
      await page.getByRole('dialog', { name: 'Affirmation du jour' }).getByRole('button', { name: "J'integre" }).click();
      await expect(page.getByRole('dialog', { name: 'Cadeau quotidien' })).toBeHidden();
      await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
      const call = (url, options) => page.evaluate(async ({ url, options }) => {
        const response = await fetch(url, options);
        return { status: response.status, body: await response.json() };
      }, { url, options });
      await paperRuntime({ page, backend, fixtures, barrier, row, call, paperCaseIds });
      assert.deepEqual(row.pageErrors, []);
      assert.deepEqual(row.externalRequests, []);
      row.passed = true;
    } finally { await browser.close(); }
  }
}
