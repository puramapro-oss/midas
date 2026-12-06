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
  serverLog = createWriteStream(out + 'browser-followup-server.log', { flags: 'wx' });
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
  writeFileSync(out + 'browser-followup-results.json', JSON.stringify(report, null, 2) + '\n');
});

for (const scenario of ['rapid-prefetch', 'mobile-keyboard-touch', 'offline-recovery']) {
  test('iPhone 14: ' + scenario, async () => {
    const row = { name: scenario, consoleErrors: [], pageErrors: [], requestsFailed: [], focus: [], externalRequests: [] };
    report.projects.push(row);
    const browser = await webkit.launch();
    try {
      const context = await browser.newContext({ ...devices['iPhone 14'], ignoreHTTPSErrors: true, locale: 'fr-FR' });
      context.on('request', r => { if (new URL(r.url()).origin !== base) row.externalRequests.push(r.url()); });
      const page = await context.newPage();
      page.on('console', m => { if (m.type() === 'error') row.consoleErrors.push(m.text()); });
      page.on('pageerror', e => row.pageErrors.push({ message: e.message, stack: e.stack }));
      page.on('requestfailed', r => row.requestsFailed.push({ url: r.url(), error: r.failure()?.errorText }));
      if (scenario === 'rapid-prefetch') {
        for (let run = 0; run < 11; run++) {
          assert.equal((await page.goto(base, { waitUntil: 'domcontentloaded' })).status(), 200);
          await expect(page.getByRole('heading', { level: 1 })).toContainText('sans ordre réel');
          await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        }
        // Settle only after the stress sequence; no errors are filtered.
        await page.waitForLoadState('networkidle');
        assert.deepEqual(row.pageErrors, []);
        assert.deepEqual(row.consoleErrors, []);
      } else if (scenario === 'mobile-keyboard-touch') {
        await page.goto(base, { waitUntil: 'networkidle' });
        await expect(page.getByTestId('cookie-banner')).toBeVisible();
        await page.screenshot({ path: out + 'webkit-mobile-consent.png', fullPage: true });
        const refuse = page.getByTestId('cookie-refuse');
        let reached = false;
        // Independent static control proves this WebKit uses Option-Tab for links/buttons.
        for (let i = 0; i < 35; i++) {
          await page.keyboard.press('Alt+Tab');
          row.focus.push(await page.evaluate(() => ({ tag: document.activeElement.tagName,
            label: document.activeElement.textContent?.trim().slice(0, 100), testId: document.activeElement.getAttribute('data-testid') })));
          if (await refuse.evaluate(el => el === document.activeElement)) { reached = true; break; }
        }
        assert.ok(reached, 'Option-Tab must reach the consent refusal');
        row.focusStyles = await refuse.evaluate(el => { const s = getComputedStyle(el); return { outline: s.outline, boxShadow: s.boxShadow }; });
        await page.screenshot({ path: out + 'webkit-mobile-focus.png', fullPage: true });
        await page.keyboard.press('Enter');
        await expect(page.getByTestId('cookie-banner')).toHaveCount(0);
        assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('midas-cookie-consent'))),
          { necessary: true, analytics: false, performance: false });
        await page.getByRole('link', { name: /Lire l’avertissement/ }).tap();
        await expect(page).toHaveURL(base + '/legal/disclaimer');
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        await page.waitForLoadState('networkidle');
        row.overflowPx = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        assert.equal(row.overflowPx, 0);
        await page.screenshot({ path: out + 'webkit-mobile-legal.png', fullPage: true });
        assert.deepEqual(row.pageErrors, []); assert.deepEqual(row.consoleErrors, []);
      } else {
        await page.goto(base, { waitUntil: 'networkidle' });
        await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
        await context.setOffline(true);
        row.offlineApi = await page.evaluate(async () => {
          const response = await fetch('/api/market/prices');
          return { status: response.status, body: await response.json() };
        });
        assert.deepEqual(row.offlineApi, { status: 503, body: { error: 'offline', cached: false } });
        await page.goto(base + '/legal/privacy', { waitUntil: 'domcontentloaded' });
        row.offlineContent = await page.locator('body').innerText();
        assert.match(row.offlineContent, /hors.ligne/i);
        await context.setOffline(false);
        assert.equal((await page.goto(base, { waitUntil: 'networkidle' })).status(), 200);
        await expect(page.getByRole('heading', { level: 1 })).toContainText('sans ordre réel');
        row.recovered = true;
      }
      assert.deepEqual(row.externalRequests, []);
      row.passed = true;
      await context.close();
    } finally { await browser.close(); }
  });
}
