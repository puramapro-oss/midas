// Two explicitly bounded proofs: anonymous built app and component browsers.
// Does not mock Auth success or claim a native SQL/Auth end-to-end result.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFile, readdir, writeFile, mkdtemp } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium, webkit, expect } from '@playwright/test';
import { createServer } from 'vite';
import { localRuntimeEnvironment } from '../../../tests/midasquota/local-runtime.mjs';
import { assertFreePorts } from '../../../tests/authenticated/backend.mjs';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const directory = fileURLToPath(new URL('./', import.meta.url));
const base = 'http://127.0.0.1:4611';
const report = { startedAt: new Date().toISOString(), scope: ['ANONYMOUS_BUILT_APP', 'COMPONENT_BROWSER_ONLY'],
  authenticatedNativeE2E: 'BLOCKED_SYSV_PREREQUISITE', projects: [], brokerRequests: 0, passed: false };
let child; let vite; let nextLog = '';
async function stopChild() {
  if (!child || child.exitCode !== null) return;
  const ended = once(child, 'exit'); child.kill('SIGTERM'); await ended;
}
try {
  await assertFreePorts([4611]);
  child = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '--hostname', '127.0.0.1', '--port', '4611'],
    { cwd: root, env: localRuntimeEnvironment(process.env), stdio: ['ignore', 'pipe', 'pipe'] });
  for (const stream of [child.stdout, child.stderr]) stream.on('data', data => { nextLog += data; });
  let ready = false;
  for (let attempt = 0; attempt < 60; attempt++) {
    if (child.exitCode !== null) throw new Error('BUILT_APP_EXITED');
    try { if ((await fetch(base + '/api/midas-modes')).status === 401) { ready = true; break; } } catch { /* startup */ }
    await delay(250);
  }
  assert.ok(ready, 'built app ready');
  for (const [name, engine] of [['Chromium', chromium], ['WebKit', webkit]]) {
    const row = { name, phase: 'ANONYMOUS_BUILT_APP', pageErrors: [], externalRequests: [] }; report.projects.push(row);
    const browser = await engine.launch({ executablePath: engine === chromium ?
      '/Users/matissdornier/Library/Caches/ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-mac-arm64/chrome-headless-shell' :
      '/private/tmp/midas-t01-playwright-1.62.1/webkit-2336/pw_run.sh' });
    try {
      const page = await browser.newPage();
      page.on('pageerror', error => row.pageErrors.push(error.message));
      await page.route('**/*', route => {
        if (new URL(route.request().url()).origin === base) return route.continue();
        row.externalRequests.push(new URL(route.request().url()).origin); return route.abort();
      });
      await page.goto(base + '/dashboard/modes');
      await expect(page).toHaveURL(/\/login\?/);
      const receipt = await page.evaluate(async () => {
        const response = await fetch('/api/midas-modes?ownerId=foreign');
        return { status: response.status, cache: response.headers.get('cache-control'), body: await response.json() };
      });
      assert.equal(receipt.status, 401); assert.match(receipt.cache, /private.*no-store/);
      assert.equal((await page.request.post(base + '/api/midas-modes')).status(), 405);
      assert.deepEqual(row.pageErrors, []); assert.deepEqual(row.externalRequests, []);
      row.passed = true;
    } finally { await browser.close(); }
  }
  await stopChild();
  await assertFreePorts([4611]);
  const css = (await readdir(root + '.next/static/chunks')).filter(file => file.endsWith('.css'));
  const builtCss = (await Promise.all(css.map(file => readFile(root + '.next/static/chunks/' + file, 'utf8')))).join('\n');
  vite = await createServer({ root: directory, configFile: false, envFile: false, clearScreen: false,
    cacheDir: await mkdtemp('/private/tmp/midas-t01-component-vite-'),
    server: { host: '127.0.0.1', port: 4611, strictPort: true, hmr: false, fs: { allow: [root] } },
    plugins: [{ name: 'exact-built-css', configureServer(server) {
      server.middlewares.use('/__built.css', (_request, response) => { response.setHeader('Content-Type', 'text/css'); response.end(builtCss); });
    } }],
  });
  await vite.listen();
  for (const [name, engine] of [['Chromium', chromium], ['WebKit', webkit]]) {
    const row = { name, phase: 'COMPONENT_BROWSER_ONLY', pageErrors: [], externalRequests: [], layouts: [] }; report.projects.push(row);
    const browser = await engine.launch({ executablePath: engine === chromium ?
      '/Users/matissdornier/Library/Caches/ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-mac-arm64/chrome-headless-shell' :
      '/private/tmp/midas-t01-playwright-1.62.1/webkit-2336/pw_run.sh' });
    try {
      const page = await browser.newPage();
      page.on('pageerror', error => row.pageErrors.push(error.message));
      await page.route('**/*', route => {
        if (new URL(route.request().url()).origin === base) return route.continue();
        row.externalRequests.push(new URL(route.request().url()).origin); return route.abort();
      });
      await page.goto(base + '/component-fixture.html');
      await expect(page.getByRole('radio')).toHaveCount(3);
      for (const label of ['Autonome', 'Jev + Grok Crypto', 'Multi-IA Comparatif']) {
        await page.getByRole('radio', { name: label, exact: true }).check();
        await expect(page.getByRole('heading', { name: label, exact: true })).toBeVisible();
        await expect(page.locator('#midas-mode-result')).toContainText('Indisponible');
      }
      await expect(page.locator('#midas-mode-result')).toContainText('Observations serveur');
      await page.getByRole('radio', { name: 'Autonome', exact: true }).focus();
      await page.keyboard.press('ArrowRight');
      await expect(page.getByRole('radio', { name: 'Jev + Grok Crypto', exact: true })).toBeChecked();
      await expect(page.locator('#midas-mode-result')).toContainText('Guide Jev exact');
      await expect(page.locator('button')).toHaveCount(0);
      for (const width of [320, 390, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        const size = await page.evaluate(() => ({ viewport: innerWidth, document: document.documentElement.scrollWidth }));
        assert.ok(size.document <= size.viewport, JSON.stringify(size)); row.layouts.push(size);
      }
      assert.deepEqual(row.pageErrors, []); assert.deepEqual(row.externalRequests, []);
      row.passed = true;
    } finally { await browser.close(); }
  }
  report.passed = true;
} catch (error) { report.error = String(error); process.exitCode = 1; }
finally {
  await stopChild(); await vite?.close(); report.finishedAt = new Date().toISOString();
  await writeFile(directory + 'browser-independent.json', JSON.stringify(report, null, 2) + '\n');
  await writeFile(directory + 'browser-independent-next.log', nextLog);
}
console.log(JSON.stringify(report));
