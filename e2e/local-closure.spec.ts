import { test, expect } from '@playwright/test';

// Active local replacements for relevant assertions in frozen pre-NIYAMA suites.
// No provider login, database-backed consent or real financial operation is claimed.
test('callback without code redirects to the missing-code login error', async ({ request, baseURL }) => {
  const response = await request.get('/api/auth/callback', { maxRedirects: 0 });
  expect(response.status()).toBe(307);
  const location = new URL(response.headers().location);
  expect(location.origin).toBe(baseURL);
  expect(location.pathname).toBe('/login');
  expect(location.search).toBe('?error=missing_code');
});

for (const [source, destination] of [
  ['/mentions-legales', '/legal/mentions'],
  ['/politique-confidentialite', '/legal/privacy'],
  ['/cgv', '/legal/cgv'],
  ['/cgu', '/legal/cgu'],
]) {
  test(`legal redirect ${source} preserves its accepted destination`, async ({ request, baseURL }) => {
    const response = await request.get(source, { maxRedirects: 0 });
    expect(response.status()).toBe(308);
    const location = new URL(response.headers().location, baseURL);
    expect(location.origin).toBe(baseURL);
    expect(location.pathname).toBe(destination);
    expect(location.search).toBe('');
  });
}

test('public metadata describes the educational NIYAMA service', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveTitle('MIDAS | Comprendre les marchés crypto');
  const description = 'Information générale et simulations pédagogiques pour comprendre les marchés crypto, sans ordre réel ni conseil personnalisé.';
  for (const selector of ['meta[name="description"]', 'meta[property="og:description"]', 'meta[name="twitter:description"]']) {
    await expect(page.locator(selector)).toHaveAttribute('content', description);
  }
  for (const selector of ['meta[property="og:title"]', 'meta[name="twitter:title"]']) {
    await expect(page.locator(selector)).toHaveAttribute('content', 'MIDAS | Comprendre les marchés crypto');
  }
});

test('the production service worker activates on the local TLS origin', async ({ page, baseURL }) => {
  await page.goto('/');
  await expect.poll(() => page.evaluate(async () => {
    if (!('serviceWorker' in navigator)) return null;
    const registration = await navigator.serviceWorker.getRegistration('/');
    return registration?.active ? { state: registration.active.state,
      script: registration.active.scriptURL, scope: registration.scope } : null;
  })).toEqual({ state: 'activated', script: `${baseURL}/sw.js`, scope: `${baseURL}/` });
});

for (const custom of [false, true]) {
  test(`anonymous cookie ${custom ? 'custom choice' : 'refusal'} persists without claiming database sync`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto('/');
    await expect(page.getByTestId('cookie-banner')).toBeVisible();
    if (custom) {
      await page.getByTestId('cookie-customize-toggle').click();
      await page.getByTestId('cookie-analytics-toggle').click();
    }
    const responsePromise = page.waitForResponse(response =>
      new URL(response.url()).pathname === '/api/legal/cookie-consent' && response.request().method() === 'POST');
    await page.getByTestId(custom ? 'cookie-save-custom' : 'cookie-refuse').click();
    const response = await responsePromise;
    expect(response.request().postDataJSON()).toEqual({ mesure: custom, marketing: false });
    expect(response.status()).toBe(200);
    expect(await response.json()).toEqual({ ok: true, synced: false });
    const expected = { necessary: true, analytics: custom, performance: false };
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('midas-cookie-consent') ?? 'null'))).toEqual(expected);
    await expect(page.getByTestId('cookie-banner')).toHaveCount(0);
    await page.reload();
    // Longer than the component's one-second initial display delay.
    await page.waitForTimeout(1200);
    await expect(page.getByTestId('cookie-banner')).toHaveCount(0);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('midas-cookie-consent') ?? 'null'))).toEqual(expected);
    expect(errors).toEqual([]);
  });
}
