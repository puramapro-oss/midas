// Isolate browser-engine cancellation from MIDAS, auth, CORS and service workers.
import assert from 'node:assert/strict';
import http from 'node:http';
import { createRequire } from 'node:module';
import { writeFile } from 'node:fs/promises';
const require = createRequire('/work/source-760adaf/package.json');
const { chromium, webkit } = require('@playwright/test');
const report = { checkedAt: new Date().toISOString(), node: process.version,
  playwright: require('@playwright/test/package.json').version, cells: [], providerRequests: 0 };
let release, requested, apiRequests = 0;
const server = http.createServer((req, res) => {
  if (req.url === '/replacement') {
    requested(); release.then(() => res.writeHead(200, { 'Content-Type': 'text/html' }).end('<p>replacement</p>'));
  } else if (req.url === '/api/daily-gift') { apiRequests++; res.writeHead(503).end('{}'); }
  else res.writeHead(200, { 'Content-Type': 'text/html' }).end('<p>initial</p>');
});
await new Promise(resolve => server.listen(4642, '127.0.0.1', resolve));
try {
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch();
    try {
      for (const navigating of [false, true]) {
        const context = await browser.newContext(); const page = await context.newPage();
        const row = { browser: engine.name(), version: browser.version(), navigating, pageErrors: [], unhandled: [], requests: [] };
        report.cells.push(row); apiRequests = 0;
        page.on('pageerror', error => row.pageErrors.push({ name: error.name, message: error.message, stack: error.stack }));
        await page.exposeFunction('recordUnhandled', message => row.unhandled.push(message));
        await page.addInitScript(() => addEventListener('unhandledrejection', event => window.recordUnhandled(String(event.reason))));
        await page.goto('http://127.0.0.1:4642/initial');
        const handle = await page.evaluateHandle(() => ({ origin: location.origin, document }));
        let nav, unblock;
        if (navigating) {
          release = new Promise(resolve => { unblock = resolve; });
          const pending = new Promise(resolve => { requested = resolve; });
          nav = page.goto('http://127.0.0.1:4642/replacement');
          await pending;
        }
        // Equivalent to the existing caught GET. No application code loaded.
        const fetchResult = handle.evaluate(async original => {
          const result = { sameDocument: original.document === document, sameOrigin: original.origin === location.origin };
          try { const res = await fetch('/api/daily-gift'); return { ...result, status: res.status, caught: false }; }
          catch (error) { return { ...result, status: null, caught: true, error: String(error) }; }
        });
        if (navigating && engine === chromium) {
          // Chromium holds the fetch while navigation is pending; release boundedly.
          await new Promise(resolve => setTimeout(resolve, 100)); unblock();
        }
        try { row.result = await fetchResult; } catch { row.result = { contextDestroyed: true }; }
        if (navigating) { unblock(); await nav; }
        row.serverApiRequests = apiRequests;
        await context.close();
        if (!navigating) {
          assert.deepEqual(row.result, { sameDocument: true, sameOrigin: true, status: 503, caught: false });
          assert.equal(apiRequests, 1); assert.deepEqual(row.pageErrors, []);
        }
        assert.deepEqual(row.unhandled, []);
      }
    } finally { await browser.close(); }
  }
  const affected = report.cells.find(row => row.browser === 'webkit' && row.navigating);
  report.engineCancellationReproduced = affected.result.caught === true && affected.result.sameDocument &&
    affected.result.sameOrigin && affected.serverApiRequests === 0 && affected.pageErrors.length > 0 &&
    affected.pageErrors.every(error => error.message.includes('due to access control checks.'));
  report.status = report.engineCancellationReproduced ? 'PASS_MECHANISM_REPRODUCED' : 'NOT_REPRODUCED';
} finally {
  await new Promise(resolve => server.close(resolve));
  await writeFile('/work/tools/webkit-navigation-control.json', JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
}
console.log(JSON.stringify(report));
