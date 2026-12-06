import { expect, test } from '@playwright/test';
import { expectIsolatedFixture, expectJsonResponse } from './helpers';

test.beforeEach(async ({ baseURL }) => {
  expectIsolatedFixture(baseURL);
  expect(baseURL).toBe('https://127.0.0.1:4612');
  expect(baseURL).not.toContain('midas.purama.dev');
});

for (const path of ['/api/cron/contest-weekly', '/api/cron/contest-monthly']) {
  test(`GET ${path} without a bearer is exactly 401`, async ({ request }) => {
    const response = await request.get(path);
    await expectJsonResponse(response, 401, 'Unauthorized');
  });
}
