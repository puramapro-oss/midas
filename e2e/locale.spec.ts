import { expect, test } from '@playwright/test';

test('ranks supported browser languages and gives the saved preference priority', async ({ page }) => {
  await page.setExtraHTTPHeaders({ 'Accept-Language': 'fi, de;q=0.2, ar-EG;q=0.9' });
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');

  const saved = await page.request.post('/api/locale', { data: { locale: 'it' } });
  expect(await saved.json()).toEqual({ success: true, locale: 'it' });
  const rejected = await page.request.post('/api/locale', { data: { locale: 'invalid' } });
  expect(rejected.status()).toBe(400);

  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', 'it');
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
});
