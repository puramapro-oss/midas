import { expect, test } from '@playwright/test';

// The browser must issue its own locale header on normal navigation.
test.use({ locale: 'ar-EG' });

test('ranks supported browser languages and gives the saved preference priority', async ({ page }) => {
  const weighted = await page.request.get('/', {
    headers: { 'Accept-Language': 'fi, de;q=0.2, ja;q=0.9' },
  });
  expect(weighted.ok()).toBe(true);
  expect(await weighted.text()).toMatch(/<html\b[^>]*\blang="ja"/);

  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');

  const postLocale = (locale: string) => page.evaluate(async (value) => {
    const response = await fetch('/api/locale', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ locale: value }),
    });
    return { status: response.status, body: await response.json() };
  }, locale);
  const saved = await postLocale('it');
  expect(saved).toEqual({ status: 200, body: { success: true, locale: 'it' } });
  const rejected = await postLocale('invalid');
  expect(rejected.status).toBe(400);
  expect(rejected.body).toEqual({ error: 'Invalid locale' });

  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', 'it');
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
});
