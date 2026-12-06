// Independent T8 public acceptance; no product/config edits or auth simulation.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { createWriteStream, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createServer } from 'node:net';
import https from 'node:https';
import { setTimeout as delay } from 'node:timers/promises';

const root = '/Users/matissdornier/purama/midas/.worktrees/midas-t1-integration-20261012';
const out = fileURLToPath(new URL('./integrated-27b9e5a/', import.meta.url));
const sha = '27b9e5aeaebc501324dcebbbda0fe57ac3f3a6de';
assert.equal(execFileSync('/usr/bin/git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim(), sha);
const require = createRequire(root + '/package.json');
const { chromium, webkit, devices, expect } = require('@playwright/test');
const { localTlsFixture } = await import(pathToFileURL(root + '/tests/midasquota/local-tls-fixture.mjs'));
const { spki } = localTlsFixture();
const base = 'https://127.0.0.1:4612';
const report = { sha, scope: 'public loopback production; cold browser context then 10 warm navigations; no OS cache flush or physical device', projects: [] };
let child;
let exit;
let serverLog;

before(async () => {
  for (const port of [4611, 4612]) {
    const probe = createServer().listen(port, '127.0.0.1');
    await once(probe, 'listening');
    await new Promise(resolve => probe.close(resolve));
  }
  serverLog = createWriteStream(out + 'browser-acceptance-server.log', { flags: 'wx' });
  const start = performance.now();
  child = spawn(process.execPath, ['tests/midasquota/local-https.mjs'], { cwd: root, env: {
    PATH: process.env.PATH, MIDAS_SYNTHETIC_TLS_FIXTURE: process.env.MIDAS_SYNTHETIC_TLS_FIXTURE,
  }, stdio: ['ignore', 'pipe', 'pipe'] });
  exit = once(child, 'exit');
  child.stdout.pipe(serverLog, { end: false }); child.stderr.pipe(serverLog, { end: false });
  for (let i = 0; i < 100; i++) {
    assert.equal(child.exitCode, null, 'Owned local server exited');
    const status = await new Promise(resolve => {
      const request = https.get(base, { rejectUnauthorized: false, timeout: 1000 }, response => { response.resume(); resolve(response.statusCode); });
      request.on('error', () => resolve(0)); request.on('timeout', () => request.destroy());
    });
    if (status === 200) { report.serverReadyMs = Math.round(performance.now() - start); return; }
    await delay(100);
  }
  assert.fail('Owned server did not become ready');
});
after(async () => {
  if (child?.exitCode === null) { child.kill('SIGTERM'); await exit; }
  serverLog?.end();
  writeFileSync(out + 'browser-acceptance-results.json', JSON.stringify(report, null, 2) + '\n');
});

for (const [name, type] of [['Desktop Chrome', chromium], ['iPhone 14', webkit]]) {
  test(name + ': cold/warm navigation, keyboard consent and legal link', async () => {
    const row = { name, browser: type.name(), samples: [], focus: [], consoleErrors: [], pageErrors: [], externalRequests: [] };
    report.projects.push(row);
    const browser = await type.launch(type === chromium ? { args: [`--ignore-certificate-errors-spki-list=${spki}`] } : {});
    try {
      const context = await browser.newContext({ ...devices[name], ignoreHTTPSErrors: true, locale: 'fr-FR', timezoneId: 'Europe/Paris' });
      // Observe without routing: Playwright routing disables the HTTP cache and
      // would invalidate the cold/warm comparison. Only public links are used.
      context.on('request', request => {
        if (new URL(request.url()).origin !== base) row.externalRequests.push(request.url());
      });
      const page = await context.newPage();
      page.on('console', message => { if (message.type() === 'error') row.consoleErrors.push(message.text()); });
      page.on('pageerror', error => row.pageErrors.push(error.message));
      for (let run = 0; run < 11; run++) {
        const start = performance.now();
        const response = await page.goto(base, { waitUntil: 'domcontentloaded' });
        assert.equal(response.status(), 200);
        await expect(page.getByRole('heading', { level: 1 })).toContainText('sans ordre réel');
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        const visibleContentMs = Math.round(performance.now() - start);
        const timing = await page.evaluate(() => {
          const nav = performance.getEntriesByType('navigation')[0];
          return { domContentLoadedMs: Math.round(nav.domContentLoadedEventEnd), ttfbMs: Math.round(nav.responseStart),
            transferBytes: nav.transferSize, overflowPx: document.documentElement.scrollWidth - document.documentElement.clientWidth,
            resources: performance.getEntriesByType('resource').length };
        });
        row.samples.push({ run, visibleContentMs, ...timing });
        assert.ok(visibleContentMs < 4000); assert.ok(timing.domContentLoadedMs < 2000); assert.ok(timing.overflowPx <= 0);
      }
      await expect(page.getByTestId('cookie-banner')).toBeVisible();
      const keyboardReach = async locator => {
        for (let i = 0; i < 35; i++) {
          await page.keyboard.press('Tab');
          row.focus.push(await page.evaluate(() => ({ tag: document.activeElement.tagName,
            label: document.activeElement.textContent?.trim().slice(0, 100), testId: document.activeElement.getAttribute('data-testid') })));
          if (await locator.evaluate(element => element === document.activeElement)) return;
        }
        assert.fail('Required control unreachable with Tab');
      };
      await keyboardReach(page.getByTestId('cookie-refuse'));
      await page.keyboard.press('Enter');
      await expect(page.getByTestId('cookie-banner')).toHaveCount(0);
      assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('midas-cookie-consent'))),
        { necessary: true, analytics: false, performance: false });
      await page.screenshot({ path: out + type.name() + '-landing.png', fullPage: true });
      const disclaimer = page.getByRole('link', { name: /Lire l’avertissement/ });
      await keyboardReach(disclaimer);
      await page.keyboard.press('Enter');
      await expect(page).toHaveURL(base + '/legal/disclaimer');
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      assert.deepEqual(row.pageErrors, []); assert.deepEqual(row.consoleErrors, []); assert.deepEqual(row.externalRequests, []);
      row.passed = true;
      await context.close();
    } finally { await browser.close(); }
  });
}
