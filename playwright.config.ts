import { defineConfig, devices } from '@playwright/test';
import { localTlsFixture } from './tests/midasquota/local-tls-fixture.mjs';
import { officialHttpsCommand, resolveNode24 } from './tests/midasquota/node24-bin.mjs';

const node24 = resolveNode24();
if (!node24.version.startsWith('24.')) {
  throw new Error(`Playwright bench requires Node 24, resolved ${node24.version}`);
}
process.stderr.write(`MIDAS_PLAYWRIGHT_NODE ${node24.version} ${node24.bin}\n`);
process.env.MIDAS_PLAYWRIGHT_HTTPS_COMMAND = officialHttpsCommand(node24.bin);

const { spki } = localTlsFixture();

const port = Number(process.env.MIDAS_E2E_PORT ?? '4612');
if (port !== 4612) {
  throw new Error('MIDAS_E2E_PORT must use the T1-reserved TLS port 4612');
}
const baseURL = `https://127.0.0.1:${port}`;
if (process.env.PLAYWRIGHT_BASE_URL && process.env.PLAYWRIGHT_BASE_URL !== baseURL) {
  throw new Error('External or unattested Playwright servers are not allowed');
}
if (process.env.MIDAS_E2E_ISOLATED !== undefined && process.env.MIDAS_E2E_ISOLATED !== '1') {
  throw new Error('MIDAS_E2E_ISOLATED must stay 1 on the reserved TLS fixture');
}
process.env.MIDAS_E2E_ISOLATED = '1';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: 1,
  reporter: [['html'], ['list']],
  timeout: 30000,
  expect: { timeout: 10000 },
  use: {
    baseURL,
    // Synthetic TLS fixture; this context-wide option is not provider TLS proof.
    ignoreHTTPSErrors: true,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'on-first-retry',
    locale: 'fr-FR',
    timezoneId: 'Europe/Paris',
  },
  projects: [
    {
      name: 'Desktop Chrome',
      use: { ...devices['Desktop Chrome'],
        // Chromium service workers require certificate-level trust, not merely
        // Playwright context ignoreHTTPSErrors. Pin this ephemeral public key.
        launchOptions: { args: [`--ignore-certificate-errors-spki-list=${spki}`] },
      },
    },
    {
      name: 'iPhone 14',
      use: { ...devices['iPhone 14'] },
    },
    {
      name: 'iPad (gen 7)',
      use: { ...devices['iPad (gen 7)'] },
    },
    {
      name: 'Pixel 5',
      use: { ...devices['Pixel 5'],
        launchOptions: { args: [`--ignore-certificate-errors-spki-list=${spki}`] },
      },
    },
  ],
  webServer: {
    // Build the candidate with local-runtime.mjs build before running this suite.
    command: officialHttpsCommand(node24.bin),
    url: baseURL,
    ignoreHTTPSErrors: true,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
