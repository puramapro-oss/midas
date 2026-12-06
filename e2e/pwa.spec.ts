import { test, expect } from '@playwright/test';

test.describe('PWA', () => {
  test('the install manifest and touch icon expose decodable MIDAS icons', async ({ page }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    const manifestPath = await page.locator('link[rel="manifest"]').getAttribute('href');
    expect(manifestPath).toBeTruthy();
    const response = await page.request.get(new URL(manifestPath!, page.url()).href);
    expect(response.ok()).toBe(true);
    const manifest = await response.json();
    expect(manifest.name).toBe('MIDAS Trading AI');
    expect(manifest.display).toBe('standalone');
    const icons: Array<{ url: string; size: number }> = [];
    for (const size of [192, 512]) {
      const icon = manifest.icons.find((entry: { sizes: string }) => entry.sizes === `${size}x${size}`);
      expect(icon).toMatchObject({ type: 'image/png' });
      icons.push({ url: new URL(icon.src, response.url()).href, size });
    }
    const touchPath = await page.locator('link[rel="apple-touch-icon"]').first().getAttribute('href');
    expect(touchPath).toBeTruthy();
    icons.push({ url: new URL(touchPath!, page.url()).href, size: 180 });
    const dimensions = await page.evaluate((icons) =>
      Promise.all(icons.map(async ({ url }) => {
        const image = new Image();
        image.src = url;
        await image.decode();
        return [image.naturalWidth, image.naturalHeight];
      })), icons);
    expect(dimensions).toEqual(icons.map(({ size }) => [size, size]));
  });

  test('page has viewport meta tag', async ({ page }) => {
    await page.goto('/');
    const viewport = page.locator('meta[name="viewport"]');
    await expect(viewport).toHaveAttribute('content', /width/);
  });

  test('page has theme-color meta tag', async ({ page }) => {
    await page.goto('/');
    const themeColor = page.locator('meta[name="theme-color"]');
    const count = await themeColor.count();
    expect(count).toBeGreaterThan(0);
  });
});
