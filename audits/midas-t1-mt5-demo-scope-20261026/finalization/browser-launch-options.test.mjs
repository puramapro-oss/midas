import assert from 'node:assert/strict';
import { test } from 'node:test';
import { localBrowserLaunchOptions } from './browser-launch-options.mjs';

const spki = Buffer.alloc(32, 1).toString('base64');
test('uses package-resolved revisions and enables Chromium sandbox', () => {
  const options = localBrowserLaunchOptions('chromium', spki, {});
  assert.equal(options.chromiumSandbox, true);
  assert.equal(options.executablePath, undefined);
  assert.deepEqual(options.args, [`--ignore-certificate-errors-spki-list=${spki}`]);
  assert.deepEqual(localBrowserLaunchOptions('webkit', spki, {}), { env: {} });
});
test('does not forward credentials or parent NODE_OPTIONS to either browser', () => {
  for (const name of ['chromium', 'webkit']) {
    assert.deepEqual(localBrowserLaunchOptions(name, spki,
      { PATH: '/synthetic', HOME: '/synthetic-home', METAAPI_TOKEN: 'not-a-credential', NODE_OPTIONS: '--invalid' }).env,
    { PATH: '/synthetic', HOME: '/synthetic-home' });
  }
});
test('rejects an unknown engine and malformed certificate pins', () => {
  assert.throws(() => localBrowserLaunchOptions('remote', spki), /LOCAL_BROWSER_REQUIRED/);
  for (const value of ['', null, 'a'.repeat(64), `${spki}\n--no-sandbox`]) {
    assert.throws(() => localBrowserLaunchOptions('chromium', value), /LOCAL_TLS_SPKI_REQUIRED/);
  }
});
