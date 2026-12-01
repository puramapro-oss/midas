import { test, expect } from '@playwright/test';
import { expectJsonResponse } from './helpers';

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
  test('POST /api/contact returns success with the local database dependency fixture', async ({ request }) => {
    const res = await request.post('/api/contact', {
      data: { name: 'Test User', email: 'test@example.com', subject: 'Test Subject', message: 'Ceci est un message de test.' },
    });
    const body = await expectJsonResponse(res, 200);
    expect(body.success || body.error).toBeTruthy();
    expect(body.success).toBe(true);
    expect(body).toEqual({ success: true });
  });

  test('POST /api/contact with invalid data returns 400', async ({ request }) => {
    const res = await request.post('/api/contact', {
      data: { name: '' },
    });
    const body = await expectJsonResponse(res, 400, 'Le nom est requis');
    expect(body.error).toBeTruthy();
  });

  test('GET /api/faq returns the isolated empty public collection', async ({ request }) => {
    const res = await request.get('/api/faq');
    const body = await expectJsonResponse(res, 200);
    expect(body.articles || body.error).toBeTruthy();
    expect(Array.isArray(body.articles)).toBe(true);
    expect(body.articles).toEqual([]);
  });

  test('GET /api/admin/monitoring without auth returns error', async ({ request }) => {
    const res = await request.get('/api/admin/monitoring');
    const body = await expectJsonResponse(res, 401, 'Non autorise');
    expect(body.error).toBeTruthy();
  });

  test('GET /api/admin/financement without auth returns error', async ({ request }) => {
    const res = await request.get('/api/admin/financement');
    const body = await expectJsonResponse(res, 401, 'Non autorise');
    expect(body.error).toBeTruthy();
  });
});

test.describe('P5 — Design & Animations', () => {
  test('Landing page displays its current heading and simulation boundary', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('h1')).toHaveText('Investir et trader');
    await expect(page.getByText('Mode simulation · Les ordres en argent réel sont indisponibles.')).toBeVisible();
  });

  test('Landing page renders both explained modes and its footer', async ({ page }) => {
    await page.goto('/');
    const modes = page.getByRole('region', { name: 'Modes MIDAS' });
    await expect(modes.getByRole('article')).toHaveCount(2);
    await expect(modes.getByRole('heading', { name: 'Assisté — je passe mes ordres' })).toBeVisible();
    await expect(modes.getByRole('heading', { name: 'Automatique — MIDAS exécute' })).toBeVisible();
    await expect(modes).toContainText('Le trading automatique en argent réel est indisponible.');
    const footer = page.locator('footer');
    await expect(footer).toBeVisible();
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
    const heading = page.locator('h1').first();
    await expect(heading).toBeVisible();
    await expect(heading).toHaveText(/\S/);
    const bodyWidth = await page.evaluate(() => document.body.scrollWidth);
    expect(bodyWidth).toBeLessThanOrEqual(1921);
    const documentWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(documentWidth).toBeLessThanOrEqual(1921);
  });
});

test.describe('P5 — i18n', () => {
  test('Landing uses French in the fr-FR browser context', async ({ page }) => {
    await page.goto('/');
    const lang = await page.locator('html').getAttribute('lang');
    expect(lang).toBe('fr');
  });
});
