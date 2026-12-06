// Actual MIDAS production-build checks without a fabricated Auth session.
// Authenticated dashboard and broker execution are deliberately not claimed.
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { readFile, writeFile, open, mkdtemp } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import https from 'node:https';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { chromium, webkit, devices, expect } from '@playwright/test';
import { localTlsFixture } from '../../../../tests/midasquota/local-tls-fixture.mjs';
import { localRuntimeEnvironment } from '../../../../tests/midasquota/local-runtime.mjs';
import { localBrowserLaunchOptions } from '../browser-launch-options.mjs';

assert.equal(process.versions.node.split('.')[0], '24');
const directory = path.dirname(fileURLToPath(import.meta.url));
const outputDirectory = await mkdtemp(path.join(directory, 'anonymous-run-'));
const root = path.resolve(directory, '../../../..');
const base = 'https://127.0.0.1:4612';
const report = { startedAt: new Date().toISOString(), scope: 'ACTUAL_MIDAS_ANONYMOUS_ONLY',
  sha: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim(),
  buildId: (await readFile(path.join(root, '.next/BUILD_ID'), 'utf8')).trim(),
  node: process.version, authenticated: 'NOT_TESTED_NATIVE_POSTGRES_IPC_BLOCKED', broker: 'NOT_TESTED',
  projects: [], inputs: {}, passed: false };
for (const file of ['src/components/ai/MidasModesPanel.tsx', 'src/lib/ai/midas-mode-adapters.ts',
  'package-lock.json', path.relative(root, fileURLToPath(import.meta.url)),
  path.relative(root, path.resolve(directory, '../browser-launch-options.mjs'))]) {
  report.inputs[file] = createHash('sha256').update(await readFile(path.join(root, file))).digest('hex');
}
const tls = localTlsFixture();
const log = await open(path.join(outputDirectory, 'server.log'), 'wx', 0o600);
const child = spawn(process.execPath, ['tests/midasquota/local-https.mjs'], { cwd: root,
  env: { ...localRuntimeEnvironment(), MIDAS_SYNTHETIC_TLS_FIXTURE: process.env.MIDAS_SYNTHETIC_TLS_FIXTURE },
  stdio: ['ignore', log.fd, log.fd] });
let childError;
child.on('error', error => { childError = error.message; });
const probe = () => new Promise(resolve => {
  const req = https.get(base + '/login', { rejectUnauthorized: false, timeout: 1500 }, response => {
    response.resume(); resolve(response.statusCode === 200);
  });
  req.on('error', () => resolve(false)); req.on('timeout', () => req.destroy());
});
try {
  let ready = false;
  const deadline = Date.now() + 45000;
  while (Date.now() < deadline && child.exitCode === null && !childError) {
    if (await probe()) { ready = true; break; }
    await delay(200);
  }
  assert.equal(ready, true, 'Owned local server readiness');
  for (const [name, engine, device] of [['chromium', chromium, 'Desktop Chrome'], ['webkit', webkit, 'iPhone 14']]) {
    const row = { name, executable: engine.executablePath(), pageErrors: [], externalRequests: [], checks: [], layouts: [] };
    report.projects.push(row);
    const browser = await engine.launch(localBrowserLaunchOptions(name, tls.spki));
    try {
      const context = await browser.newContext({ ...devices[device], ignoreHTTPSErrors: true, locale: 'fr-FR' });
      await context.route('**/*', route => {
        if (new URL(route.request().url()).origin === base) return route.continue();
        row.externalRequests.push(new URL(route.request().url()).origin); return route.abort();
      });
      const page = await context.newPage();
      page.on('pageerror', error => row.pageErrors.push(error.message));
      await page.goto(base + '/dashboard/modes');
      await expect(page).toHaveURL(/\/login\?next=%2Fdashboard%2Fmodes/);
      await expect(page.getByTestId('login-logo')).toBeVisible();
      await expect(page.getByTestId('email-input')).toBeVisible();
      const refuse = page.getByTestId('cookie-refuse');
      if (await refuse.isVisible()) await refuse.click();
      row.checks.push('anonymous modes route redirects to actual login');
      const api = await page.evaluate(async () => {
        const response = await fetch('/api/midas-modes?ownerId=foreign&mode=autonomous');
        return { status: response.status, cache: response.headers.get('cache-control'), body: await response.json() };
      });
      assert.equal(api.status, 401); assert.match(api.cache, /private.*no-store/);
      assert.deepEqual(api.body, { error: 'UNAUTHENTICATED' });
      const mutation = await page.evaluate(async () => (await fetch('/api/midas-modes', { method: 'POST' })).status);
      assert.equal(mutation, 405);
      row.checks.push('owner query cannot authenticate; API 401 no-store; POST 405');
      await page.getByTestId('password-input').fill('synthetic-password-only');
      await expect(page.getByTestId('password-input')).toHaveAttribute('type', 'password');
      await page.getByTestId('toggle-password').click();
      await expect(page.getByTestId('password-input')).toHaveAttribute('type', 'text');
      await page.getByTestId('toggle-password').click();
      await expect(page.getByTestId('password-input')).toHaveAttribute('type', 'password');
      row.checks.push('login controls respond without an Auth request');
      for (const width of [320, 390, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        await expect(page.getByTestId('login-button')).toBeVisible();
        const layout = await page.evaluate(() => ({ viewport: innerWidth, document: document.documentElement.scrollWidth }));
        assert.ok(layout.document <= layout.viewport, JSON.stringify(layout)); row.layouts.push(layout);
      }
      await page.getByTestId('email-input').focus();
      await page.keyboard.press('Tab');
      await expect(page.getByTestId('password-input')).toBeFocused();
      row.checks.push('320/390/1440 responsive login and keyboard focus');
      assert.deepEqual(row.pageErrors, []); assert.deepEqual(row.externalRequests, []);
      row.passed = true;
    } finally { await browser.close(); }
  }
  report.passed = true;
} catch (error) {
  report.failure = error.message;
  process.exitCode = 1;
} finally {
  if (child.exitCode === null && child.signalCode === null && !childError) {
    const exited = once(child, 'exit'); child.kill('SIGTERM'); await exited;
  }
  await log.close(); report.endedAt = new Date().toISOString();
  await writeFile(path.join(outputDirectory, 'report.json'), JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify({ passed: report.passed, receipt: path.join(outputDirectory, 'report.json'),
    projects: report.projects.map(({ name, passed }) => ({ name, passed })), failure: report.failure?.split('\n')[0] }));
}
