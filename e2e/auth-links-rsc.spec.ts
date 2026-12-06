import { test, expect } from '@playwright/test';

// Public production navigation only. The separate native Auth QA must also
// exercise these links after refresh/session mutations; this is not its substitute.
test('Auth links navigate by user intent without speculative login RSC requests or pageerrors', async ({ page }) => {
  const errors: string[] = [];
  const loginRequests: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.pathname === '/login' && url.searchParams.has('_rsc')) loginRequests.push(url.pathname + url.search);
  });
  await page.goto('/login');
  await page.getByTestId('cookie-refuse').click();
  await expect(page.getByTestId('cookie-refuse')).not.toBeVisible();
  await page.getByTestId('forgot-password-link').click();
  await expect(page.getByTestId('forgot-email-input')).toBeVisible();
  const returning = page.locator('a[href="/login"]').first();
  await returning.hover();
  // Deliberately observe the production viewport/hover prefetch interval.
  await page.waitForTimeout(1200);
  expect(loginRequests).toEqual([]);
  await returning.click();
  await expect(page.getByTestId('login-button')).toBeVisible();
  await page.getByTestId('register-link').click();
  await expect(page.getByTestId('register-button')).toBeVisible();
  await page.locator('a[href="/login"]').first().click();
  await expect(page.getByTestId('login-button')).toBeVisible();
  expect(errors).toEqual([]);
});
