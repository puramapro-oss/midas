import { defineConfig, devices } from '@playwright/test';

const port = Number(process.env.MIDAS_E2E_PORT ?? '4611');
if (!Number.isInteger(port) || port < 1024 || port > 65535) {
  throw new Error('MIDAS_E2E_PORT must be a non-privileged integer port');
}
const baseURL = `http://127.0.0.1:${port}`;
if (process.env.PLAYWRIGHT_BASE_URL && process.env.PLAYWRIGHT_BASE_URL !== baseURL) {
  throw new Error('External or unattested Playwright servers are not allowed');
}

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
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'on-first-retry',
    locale: 'fr-FR',
    timezoneId: 'Europe/Paris',
  },
  projects: [
    {
      name: 'Desktop Chrome',
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'iPhone 14',
      use: { ...devices['iPhone 14'] },
    },
  ],
  webServer: {
    // Build the candidate with local-runtime.mjs build before running this suite.
    command: `node tests/midasquota/local-runtime.mjs start ${port}`,
    url: baseURL,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
