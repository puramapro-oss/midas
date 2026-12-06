// Actual built HTTP boundary only. No authenticated/browser success implied.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { get } from 'node:http';
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { localRuntimeEnvironment } from '../../../tests/midasquota/local-runtime.mjs';
import { assertFreePorts } from '../../../tests/authenticated/backend.mjs';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const base = 'http://127.0.0.1:4611';
const report = { at: new Date().toISOString(), scope: 'ANONYMOUS_BUILT_HTTP_ONLY', checks: [], passed: false };
let child; let log = '';
try {
  await assertFreePorts([4611]);
  child = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '--hostname', '127.0.0.1', '--port', '4611'],
    { cwd: root, env: localRuntimeEnvironment(process.env), stdio: ['ignore', 'pipe', 'pipe'] });
  for (const stream of [child.stdout, child.stderr]) stream.on('data', value => { log += value; });
  let ready = false;
  for (let attempt = 0; attempt < 60; attempt++) {
    if (child.exitCode !== null) throw new Error('APP_EXITED');
    try { if ((await fetch(base + '/api/midas-modes')).status === 401) { ready = true; break; } } catch { /* startup */ }
    await delay(250);
  }
  assert.ok(ready);
  for (const suffix of ['', '?ownerId=foreign&mode=autonomous']) {
    const response = await fetch(base + '/api/midas-modes' + suffix);
    assert.equal(response.status, 401);
    assert.match(response.headers.get('cache-control'), /private.*no-store/);
    assert.deepEqual(await response.json(), { error: 'UNAUTHENTICATED' });
  }
  report.checks.push('anonymous/foreign owner query denied with no-store, no data');
  // The local fetch guard always rejects redirects. Inspect this loopback HTTP
  // response directly without following its Location or relaxing that guard.
  const page = await new Promise((resolve, reject) => {
    get(base + '/dashboard/modes', response => {
      response.resume();
      resolve({ status: response.statusCode, location: response.headers.location });
    }).on('error', reject);
  });
  assert.equal(page.status, 307); assert.match(page.location, /\/login\?/);
  report.checks.push('actual built dashboard redirects anonymous access');
  assert.equal((await fetch(base + '/api/midas-modes', { method: 'POST' })).status, 405);
  report.checks.push('no mutation endpoint'); report.passed = true;
} catch (error) { report.error = String(error); process.exitCode = 1; }
finally {
  if (child?.exitCode === null) { const ended = once(child, 'exit'); child.kill('SIGTERM'); await ended; }
  await writeFile(new URL('./anonymous-http.json', import.meta.url), JSON.stringify(report, null, 2) + '\n');
  await writeFile(new URL('./anonymous-http.log', import.meta.url), log);
}
console.log(JSON.stringify(report));
