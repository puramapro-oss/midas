import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const spec = fs.readFileSync(path.join(root, 'e2e/isolated-dashboard.spec.ts'), 'utf8');
const middleware = fs.readFileSync(path.join(root, 'src/middleware.ts'), 'utf8');
const runtime = fs.readFileSync(path.join(root, 'tests/midasquota/local-runtime.mjs'), 'utf8');

test('the isolated dashboard spec keeps every axe assertion and stays off production', () => {
  assert.equal(spec.includes('import.meta'), false);
  assert.match(spec, /toEqual\(\[\]\)/);
  assert.match(spec, /not\.toContain\('midas\.purama\.dev'\)/);
  assert.match(spec, /isolated-dashboard-session-wrong/);
  assert.equal(spec.includes('purama.pro@gmail.com'), false);
  for (const rule of ['document-title', 'html-has-lang', 'image-alt', 'button-name', 'label', 'link-name']) {
    assert.match(spec, new RegExp(rule));
  }
  for (const route of ['/dashboard', '/dashboard/markets', '/dashboard/paper', '/dashboard/backtesting', '/dashboard/settings', '/dashboard/help', '/admin', '/dashboard/wallet', '/dashboard/trading', '/admin/withdrawals']) {
    assert.equal(spec.includes(`'${route}'`), true, route);
  }
  assert.match(spec, /settings-signout-button/);
  assert.match(spec, /signout-button/);
  assert.equal(spec.includes("getByTestId('signout-button').click"), false);
  assert.equal(spec.includes("getByTestId('settings-signout-button').click"), false);
  assert.match(middleware, /pathname === '\/auth\/v1\/user'/);
  assert.match(middleware, /isolatedFixtureEnabled\(\)/);
  assert.match(middleware, /isolatedCookieUser\(/);
  assert.match(middleware, /@\/lib\/supabase\/cookie-bearer/);
  assert.equal(middleware.includes("@/lib/supabase/request-client"), false);
  assert.match(middleware, /await updateSession\(request\)/);
  assert.match(runtime, /MIDAS_E2E_ISOLATED: '1'/);
  assert.match(runtime, /SUPABASE_URL: 'http:\/\/127\.0\.0\.1:4611'/);
});
