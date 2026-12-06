// Real interruption of our disposable server, plus a separate WebKit offline control.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createWriteStream, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import https from 'node:https';
import { setTimeout as delay } from 'node:timers/promises';
const root = '/Users/matissdornier/purama/midas/.worktrees/midas-t1-integration-20261012';
const require = createRequire(root + '/package.json');
const { chromium, webkit, devices, expect } = require('@playwright/test');
const { localTlsFixture } = await import(pathToFileURL(root + '/tests/midasquota/local-tls-fixture.mjs'));
const { key, cert, spki } = localTlsFixture();
const base = 'https://127.0.0.1:4612';
const report = { sha: '27b9e5aeaebc501324dcebbbda0fe57ac3f3a6de', control: null, projects: [] };
const log = createWriteStream(new URL('./integrated-27b9e5a/network-recovery-server.log', import.meta.url), { flags: 'wx' });
let child, exit;
const status = () => new Promise(resolve => {
  const r = https.get(base, { rejectUnauthorized: false, timeout: 1000 }, res => { res.resume(); resolve(res.statusCode); });
  r.on('error', () => resolve(0)); r.on('timeout', () => r.destroy());
});
async function start() {
  assert.equal(await status(), 0, 'Never reuse a listening server');
  child = spawn(process.execPath, ['tests/midasquota/local-https.mjs'], { cwd: root,
    env: { PATH: process.env.PATH, MIDAS_SYNTHETIC_TLS_FIXTURE: process.env.MIDAS_SYNTHETIC_TLS_FIXTURE },
    stdio: ['ignore', 'pipe', 'pipe'] });
  exit = once(child, 'exit');
  child.stdout.pipe(log, { end: false }); child.stderr.pipe(log, { end: false });
  for (let i = 0; i < 100; i++) {
    assert.equal(child.exitCode, null);
    if (await status() === 200) return;
    await delay(100);
  }
  assert.fail('Owned server readiness deadline');
}
async function stop() {
  if (child?.exitCode === null) { child.kill('SIGTERM'); await exit; }
}
after(async () => {
  await stop(); log.end();
  writeFileSync(new URL('./integrated-27b9e5a/network-recovery-results.json', import.meta.url), JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
});

test('WebKit diagnostic: offline emulation with a synthetic service worker', async () => {
  const server = https.createServer({ key, cert }, (req, res) => {
    if (req.url === '/sw.js') {
      res.setHeader('Content-Type', 'application/javascript');
      res.end("self.addEventListener('install',()=>self.skipWaiting());self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));self.addEventListener('fetch',e=>{if(new URL(e.request.url).pathname==='/control')e.respondWith(new Response('synthetic-service-worker',{status:503}));});");
    } else res.end('<!doctype html><title>Local control</title>');
  });
  server.listen(4620, '127.0.0.1'); await once(server, 'listening');
  let browser;
  try {
    browser = await webkit.launch();
    const context = await browser.newContext({ ...devices['iPhone 14'], ignoreHTTPSErrors: true });
    const page = await context.newPage();
    await page.goto('https://127.0.0.1:4620');
    await page.evaluate(() => navigator.serviceWorker.register('/sw.js'));
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
    const read = () => page.evaluate(async () => {
      try { const r = await fetch('/control'); return { status: r.status, text: await r.text() }; }
      catch (e) { return { error: e.message }; }
    });
    const online = await read();
    assert.deepEqual(online, { status: 503, text: 'synthetic-service-worker' });
    await context.setOffline(true);
    report.control = { online, offlineEmulation: await read(), scope: 'diagnostic only; no application assertion relaxed' };
  } finally { await browser?.close(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
});

for (const [name, type] of [['Desktop Chrome', chromium], ['iPhone 14', webkit]]) {
  test(name + ': real local interruption and recovery', async () => {
    const row = { name, consoleErrors: [], pageErrors: [], externalRequests: [] };
    report.projects.push(row);
    await start();
    const browser = await type.launch(type === chromium ? { args: [`--ignore-certificate-errors-spki-list=${spki}`] } : {});
    try {
      const context = await browser.newContext({ ...devices[name], ignoreHTTPSErrors: true });
      context.on('request', r => { if (new URL(r.url()).origin !== base) row.externalRequests.push(r.url()); });
      const page = await context.newPage();
      page.on('console', m => { if (m.type() === 'error') row.consoleErrors.push(m.text()); });
      page.on('pageerror', e => row.pageErrors.push(e.message));
      await page.goto(base, { waitUntil: 'networkidle' });
      await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
      await stop(); assert.equal(await status(), 0);
      row.offlineApi = await page.evaluate(async () => {
        const r = await fetch('/api/market/prices'); return { status: r.status, body: await r.json() };
      });
      assert.deepEqual(row.offlineApi, { status: 503, body: { error: 'offline', cached: false } });
      await page.goto(base + '/legal/privacy', { waitUntil: 'domcontentloaded' });
      row.offlineContent = await page.locator('body').innerText();
      assert.match(row.offlineContent, /hors.ligne/i);
      await start();
      assert.equal((await page.goto(base, { waitUntil: 'networkidle' })).status(), 200);
      await expect(page.getByRole('heading', { level: 1 })).toContainText('sans ordre réel');
      row.recovered = true;
      assert.deepEqual(row.externalRequests, []);
      row.passed = true;
    } finally { await browser.close(); await stop(); }
  });
}
