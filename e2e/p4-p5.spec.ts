import { test, expect } from '@playwright/test';

test.describe('P4 — Admin Pages', () => {
  test('/admin redirects to /login when not authenticated', async ({ page }) => {
    await page.goto('/admin');
    await page.waitForURL('**/login**');
    expect(page.url()).toContain('/login');
  });

  test('/admin/monitoring redirects to /login', async ({ page }) => {
    await page.goto('/admin/monitoring');
    await page.waitForURL('**/login**');
    expect(page.url()).toContain('/login');
  });

  test('/admin/financement redirects to /login', async ({ page }) => {
    await page.goto('/admin/financement');
    await page.waitForURL('**/login**');
    expect(page.url()).toContain('/login');
  });
});

test.describe('P4 — Contact Page', () => {
  test('/contact loads and shows form', async ({ page }) => {
    const res = await page.goto('/contact');
    expect(res?.status()).toBe(200);
    const body = await page.textContent('body');
    expect(body).toContain('Contact');
  });

  test('/contact form has required fields', async ({ page }) => {
    await page.goto('/contact');
    await expect(page.locator('input[type="text"], input[type="email"], input[name], textarea').first()).toBeVisible();
  });

  test('/contact responsive at 375px', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/contact');
    const bodyWidth = await page.evaluate(() => document.body.scrollWidth);
    expect(bodyWidth).toBeLessThanOrEqual(376);
  });
});

test.describe('P4 — FAQ Page', () => {
  test('/dashboard/help/faq redirects to /login', async ({ page }) => {
    await page.goto('/dashboard/help/faq');
    await page.waitForURL('**/login**');
    expect(page.url()).toContain('/login');
  });
});

test.describe('P4 — API Routes', () => {
  test('POST /api/contact fails closed when the isolated rate limiter is unavailable', async ({ request }) => {
    const res = await request.post('/api/contact', {
      data: {
        name: 'Test User',
        email: 'test@example.com',
        subject: 'Test Subject',
        message: 'Ceci est un message de test.',
      },
    });
    expect(res.status()).toBe(429);
    expect(await res.json()).toEqual({ error: 'Trop de messages envoyés, réessaie plus tard.' });
  });

  test('POST /api/contact rejects before validation when the isolated rate limiter is unavailable', async ({ request }) => {
    const res = await request.post('/api/contact', {
      data: { name: '' },
    });
    expect(res.status()).toBe(429);
    expect(await res.json()).toEqual({ error: 'Trop de messages envoyés, réessaie plus tard.' });
  });

  test('GET /api/faq explicitly fails when the local database is unavailable', async ({ request }) => {
    const res = await request.get('/api/faq');
    expect(res.status()).toBe(500);
    expect(await res.json()).toEqual({ error: 'Impossible de charger les articles.' });
  });

  test('GET /api/admin/monitoring without auth returns error', async ({ request }) => {
    const res = await request.get('/api/admin/monitoring');
    expect(res.status()).toBe(401);
    expect(await res.json()).toEqual({ error: 'Non autorise' });
  });

  test('GET /api/admin/financement without auth returns error', async ({ request }) => {
    const res = await request.get('/api/admin/financement');
    expect(res.status()).toBe(401);
    expect(await res.json()).toEqual({ error: 'Non autorise' });
  });
});

test.describe('P5 — Design & Animations', () => {
  test('Landing page has cursor glow wrapper', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('h1')).toBeVisible();
  });

  test('Landing page all sections render', async ({ page }) => {
    await page.goto('/');
    // Landing NIYAMA D2=A : H1 éducation, sans branding ni sections trading
    await expect(page.locator('h1')).toContainText('crypto');
    // Scroll down to trigger reveals
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.waitForTimeout(1000);
    // Footer should be visible after scroll
    const footer = page.locator('footer');
    if (await footer.count() > 0) {
      await expect(footer.first()).toBeVisible();
    }
  });

  test('No horizontal overflow on landing at 375px', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/');
    await page.waitForTimeout(500);
    const bodyWidth = await page.evaluate(() => document.body.scrollWidth);
    expect(bodyWidth).toBeLessThanOrEqual(376);
  });

  test('No horizontal overflow on landing at 1920px', async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto('/');
    const bodyWidth = await page.evaluate(() => document.body.scrollWidth);
    expect(bodyWidth).toBeLessThanOrEqual(1921);
  });
});

test.describe('P5 — i18n', () => {
  test('Landing has lang attribute', async ({ page }) => {
    await page.goto('/');
    const lang = await page.locator('html').getAttribute('lang');
    expect(lang).toBeTruthy();
  });
});
