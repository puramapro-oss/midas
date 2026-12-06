import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = fs.readFileSync(path.join(root, 'e2e/a11y-android.spec.ts'), 'utf8');

test('axe spec stays loadable by the Playwright CJS transform', () => {
  assert.equal(source.includes('import.meta'), false);
  assert.match(source, /createRequire\(testInfo\.file\)\('axe-core'\)/);
  for (const rule of ['document-title', 'html-has-lang', 'image-alt', 'button-name', 'label', 'link-name']) {
    assert.match(source, new RegExp(rule));
  }
  assert.match(source, /toEqual\(\[\]\)/);
  assert.match(source, /not\.toContain\('midas\.purama\.dev'\)/);
  for (const route of [
    "'/'",
    "'/login'",
    "'/register'",
    "'/forgot-password'",
    "'/offline'",
    "'/status'",
    "'/legal/mentions'",
    "'/legal/cgu'",
    "'/legal/cgv'",
    "'/legal/privacy'",
    "'/legal/disclaimer'",
    "'/legal/cookies'",
    "'/pricing'",
    "'/changelog'",
    "'/contact'",
    "'/onboarding'",
  ]) {
    assert.equal(source.includes(route), true, route);
  }
});
