import { test, expect } from '@playwright/test';
import { dismissCookies, collectErrors, PUBLIC_PAGES, expectJsonResponse } from './helpers';

// ============================================================
// 1. PUBLIC PAGES — accessible sans auth, HTTP 200, pas d'erreur JS
// ============================================================
test.describe('Public pages load correctly', () => {
  for (const { path, name } of PUBLIC_PAGES) {
    test(`${name} (${path}) loads with HTTP 200`, async ({ page }) => {
      const errors = collectErrors(page);
      const consoleErrors: string[] = [];
      page.on('console', message => {
        if (message.type() === 'error') consoleErrors.push(message.text());
      });
      const response = await page.goto(path, { waitUntil: 'domcontentloaded' });
      expect(response?.status()).toBe(200);
      await expect(page.locator('h1').first()).toBeVisible();
      await page.waitForLoadState('load');
      // Hydration exceptions are errors, not an allowed catch-all.
      await page.evaluate(() => new Promise<void>(resolve =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
      // Retain the former public-page diagnostic window; capture every console error.
      await page.waitForTimeout(800);
      const visibleText = await page.locator('body').innerText();
      expect(visibleText.trim().length, `${path} must render meaningful content`).toBeGreaterThan(50);
      expect(visibleText, `${path} must not render a raw repeated undefined`).not.toContain('undefined undefined');
      expect(visibleText, `${path} must not render placeholder copy`).not.toMatch(/lorem ipsum/i);
      expect(errors).toEqual([]);
      expect(consoleErrors, `${path} must not emit console errors while loading`).toEqual([]);
    });
  }
});

// ============================================================
// 2. AUTH — middleware protects dashboard
// ============================================================
test.describe('Auth protection', () => {
  test('dashboard redirects to /login without session', async ({ page }) => {
    await page.goto('/dashboard');
    await page.waitForURL('**/login**');
    expect(page.url()).toContain('/login');
  });

  test('admin redirects to /login without session', async ({ page }) => {
    await page.goto('/admin');
    await page.waitForURL('**/login**');
    expect(page.url()).toContain('/login');
  });

  test('dashboard/chat redirects to /login without session', async ({ page }) => {
    await page.goto('/dashboard/chat');
    await page.waitForURL('**/login**');
    expect(page.url()).toContain('/login');
  });

  test('dashboard/wallet redirects to /login without session', async ({ page }) => {
    await page.goto('/dashboard/wallet');
    await page.waitForURL('**/login**');
    expect(page.url()).toContain('/login');
  });

  test('dashboard/settings redirects to /login without session', async ({ page }) => {
    await page.goto('/dashboard/settings');
    await page.waitForURL('**/login**');
    expect(page.url()).toContain('/login');
  });
});

// ============================================================
// 3. LOGIN PAGE — all elements present
// ============================================================
test.describe('Login page elements', () => {
  test('all login elements are present', async ({ page }) => {
    await page.goto('/login');
    await dismissCookies(page);

    await expect(page.locator('[data-testid="login-logo"]')).toBeVisible();
    await expect(page.locator('[data-testid="email-input"]')).toBeVisible();
    await expect(page.locator('[data-testid="password-input"]')).toBeVisible();
    await expect(page.locator('[data-testid="login-button"]')).toBeVisible();
    await expect(page.locator('[data-testid="google-button"]')).toBeVisible();
    await expect(page.locator('[data-testid="remember-me-checkbox"]')).toBeVisible();
    await expect(page.locator('[data-testid="forgot-password-link"]')).toBeVisible();
    await expect(page.locator('[data-testid="register-link"]')).toBeVisible();
  });

  test('register link navigates to /register', async ({ page }) => {
    await page.goto('/login');
    await dismissCookies(page);
    await expect(page.locator('[data-testid="register-link"]')).toHaveAttribute('href', '/register');
    await page.locator('[data-testid="register-link"]').click();
    await page.waitForURL('**/register');
    expect(page.url()).toContain('/register');
    await expect(page.getByTestId('register-button')).toBeVisible();
  });

  test('forgot password link navigates correctly', async ({ page }) => {
    await page.goto('/login');
    await dismissCookies(page);
    await page.locator('[data-testid="forgot-password-link"]').click();
    await page.waitForURL('**/forgot-password');
    expect(page.url()).toContain('/forgot-password');
  });

  test('Google button reaches the isolated local OAuth refusal', async ({ page, baseURL }) => {
    expect(process.env.MIDAS_E2E_ISOLATED, 'This refusal contract requires the isolated fixture').toBe('1');
    expect(baseURL).toBe('http://127.0.0.1:3000');
    await page.goto('/login');
    await dismissCookies(page);
    const refusal = page.waitForResponse(response => {
      const url = new URL(response.url());
      return url.origin === baseURL && url.pathname === '/__e2e/supabase/auth/v1/authorize';
    });
    await page.locator('[data-testid="google-button"]').click();
    const response = await refusal;
    expect(response.status()).toBe(403);
    expect(response.headers()['content-type']).toContain('application/json');
    expect((await response.json()).code).toBe('provider_disabled_for_fixture');
    await expect(page).toHaveURL(url => url.origin === baseURL &&
      url.pathname === '/__e2e/supabase/auth/v1/authorize' &&
      url.searchParams.get('provider') === 'google');
    const destination = new URL(page.url());
    const callback = new URL(destination.searchParams.get('redirect_to')!);
    expect(callback.origin).toBe(baseURL);
    expect(callback.pathname).toBe('/api/auth/callback');
    // This proves the intercepted local destination, never a Google session.
  });
});

// ============================================================
// 4. REGISTER PAGE — all elements present
// ============================================================
test.describe('Register page elements', () => {
  test('register form has all fields', async ({ page }) => {
    await page.goto('/register');
    await dismissCookies(page);

    await expect(page.locator('[data-testid="fullname-input"]')).toBeVisible();
    await expect(page.locator('[data-testid="email-input"]')).toBeVisible();
    await expect(page.locator('[data-testid="password-input"]')).toBeVisible();
    await expect(page.locator('[data-testid="register-button"]')).toBeVisible();
    await expect(page.locator('[data-testid="google-button"]')).toBeVisible();
  });

  test('login link navigates back to /login', async ({ page }) => {
    await page.goto('/register');
    await dismissCookies(page);
    await page.locator('[data-testid="login-link"]').click();
    await page.waitForURL('**/login');
    expect(page.url()).toContain('/login');
  });
});

// ============================================================
// 5. PRICING PAGE — plans and buttons
// ============================================================
test.describe('Pricing page', () => {
  test('displays PURAMA access without a separate MIDAS subscription', async ({ page }) => {
    await page.goto('/pricing');
    await dismissCookies(page);

    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Accès via PURAMA');
    await expect(page.locator('main')).toContainText('MIDAS ne propose aucun abonnement propre.');
    await expect(page.locator('main')).toContainText('Sur mobile, aucun achat ni lien d’achat n’est présenté.');
  });

  test('Pricing NIYAMA : aucun CTA d’achat, lien retour accueil présent', async ({ page }) => {
    await page.goto('/pricing');
    await dismissCookies(page);

    // D2=A : aucun checkout/stripe/plan CTA ne doit exister sur /pricing
    const purchaseCtas = page.locator('a[href*="checkout"], a[href*="stripe"], [data-testid*="plan"]');
    await expect(purchaseCtas).toHaveCount(0);
    // La page reste fonctionnelle : au moins un lien de navigation
    await expect(page.locator('a[href="/"]').first()).toBeVisible();
  });
});

// ============================================================
// 6. LEGAL PAGES — have real content
// ============================================================
test.describe('Legal pages have content', () => {
  const legalPages = [
    { path: '/legal/mentions', minChars: 500, keyword: 'purama' },
    { path: '/legal/privacy', minChars: 500, keyword: 'confidentialit' },
    { path: '/legal/cgu', minChars: 500, keyword: 'utilisat' },
    { path: '/legal/cgv', minChars: 300, keyword: 'vente' },
    { path: '/legal/cookies', minChars: 300, keyword: 'cookie' },
    { path: '/legal/disclaimer', minChars: 200, keyword: 'risque' },
  ];

  for (const { path, minChars, keyword } of legalPages) {
    test(`${path} has real content (>=${minChars} chars, contains "${keyword}")`, async ({ page }) => {
      await page.goto(path);
      await expect(page.locator('h1')).toBeVisible();
      const text = await page.locator('body').innerText();
      expect(text.length).toBeGreaterThan(minChars);
      expect(text.toLowerCase()).toContain(keyword);
    });
  }
});

// ============================================================
// 7. LANDING PAGE — sections and navigation
// ============================================================
test.describe('Landing page', () => {
  test('has the current heading, simulation boundary and account/legal CTAs', async ({ page }) => {
    await page.goto('/');
    await dismissCookies(page);

    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Investir et trader');
    await expect(page.getByText('Mode simulation · Les ordres en argent réel sont indisponibles.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Mon espace', exact: true })).toHaveAttribute('href', '/dashboard');
    await expect(page.getByRole('link', { name: 'Lire l’avertissement' })).toHaveAttribute('href', '/legal/disclaimer');
  });

  test('footer has legal links', async ({ page }) => {
    await page.goto('/');
    await dismissCookies(page);

    const footer = page.locator('footer');
    await expect(footer).toBeVisible();
    await expect(footer.getByRole('navigation', { name: 'Liens légaux' })).toBeVisible();
    const legalDestinations = ['/legal/disclaimer', '/legal/cgu', '/legal/cgv', '/legal/privacy', '/legal/mentions'];
    await expect(footer.getByRole('link')).toHaveCount(legalDestinations.length);
    for (const href of legalDestinations) {
      await expect(footer.locator(`a[href="${href}"]`)).toBeVisible();
    }
  });

  test('landing offers instrument comparison and preserves explicit execution limits', async ({ page }) => {
    await page.goto('/');
    await dismissCookies(page);

    await expect(page.getByRole('heading', { name: 'Marchés', exact: true })).toBeVisible();
    await expect(page.getByRole('searchbox', { name: 'Rechercher un instrument' })).toBeVisible();
    await expect(page.getByRole('combobox', { name: 'Marché', exact: true })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Comparer le coût de deux offres' })).toBeVisible();
    const modes = page.getByRole('region', { name: 'Modes MIDAS' });
    await expect(modes.getByRole('article')).toHaveCount(2);
    await expect(modes).toContainText('Lire ou valider une alerte ne transmet aucun ordre.');
    await expect(modes).toContainText('Le trading automatique en argent réel est indisponible.');
    const visibleText = await page.locator('main').innerText();
    expect(visibleText).not.toMatch(/Lorem ipsum|\\u[0-9a-f]{4}/i);
  });
});

// ============================================================
// 8. API ROUTES — public endpoints return correct status
// ============================================================
test.describe('API routes', () => {
  test('/api/status reports the synthetic market dependency as operational', async ({ request }) => {
    const response = await request.get('/api/status');
    const json = await expectJsonResponse(response, 200);
    expect(json.status).toBe('ok');
    expect(json.app).toBeTruthy();
    expect(json.app).toBe('midas');
    expect(json.services.public_market_data).toBe('operational');
  });

  test('/api/chat requires auth (401)', async ({ request }) => {
    const response = await request.post('/api/chat', {
      data: { message: 'test' },
    });
    await expectJsonResponse(response, 401, 'Non autorise');
  });

  test('/api/admin/stats requires auth (401)', async ({ request }) => {
    const response = await request.get('/api/admin/stats');
    await expectJsonResponse(response, 401, 'Non autorise');
  });

  test('/api/wallet requires auth (401)', async ({ request }) => {
    const response = await request.get('/api/wallet');
    await expectJsonResponse(response, 401, 'Non authentifié');
  });

  test('/api/stripe/checkout bloqué NIYAMA D2=A (403 éducation-only)', async ({ request }) => {
    const response = await request.post('/api/stripe/checkout', {
      data: { plan: 'pro', interval: 'month' },
    });
    await expectJsonResponse(response, 403, 'MIDAS est limité à l’information générale et à la simulation éducative.');
  });

  test('/api/keys/save n’existe plus (404 — suppression NIYAMA, aucune clé exchange collectée)', async ({ request }) => {
    const response = await request.post('/api/keys/save', {
      data: { apiKey: 'test', apiSecret: 'test' },
    });
    expect(response.status()).toBe(404);
  });

  test('/api/market/prices transforms the synthetic market dependency', async ({ request }) => {
    const response = await request.get('/api/market/prices');
    const body = await expectJsonResponse(response, 200);
    expect(body.prices.bitcoin).toEqual({ usd: 100, usd_24h_change: -3, usd_24h_vol: 1000 });
  });
});

// ============================================================
// 9. RESPONSIVE — mobile viewport
// ============================================================
test.describe('Mobile responsive (375px)', () => {
  test.use({ viewport: { width: 375, height: 812 } });

  test('landing page renders on mobile', async ({ page }) => {
    await page.goto('/');
    await dismissCookies(page);
    const text = await page.textContent('body');
    expect(text).toContain('MIDAS');
  });

  test('login page renders on mobile', async ({ page }) => {
    await page.goto('/login');
    await dismissCookies(page);
    await expect(page.locator('[data-testid="email-input"]')).toBeVisible();
    await expect(page.locator('[data-testid="login-button"]')).toBeVisible();
    await expect(page.locator('[data-testid="remember-me-checkbox"]')).toBeVisible();
  });

  test('pricing page renders on mobile', async ({ page }) => {
    await page.goto('/pricing');
    await dismissCookies(page);
    const text = await page.textContent('body');
    expect(text).toBeTruthy();
  });

  test('legal pages render on mobile', async ({ page }) => {
    await page.goto('/legal/mentions');
    const text = await page.textContent('body');
    expect(text?.length).toBeGreaterThan(200);
  });
});

// ============================================================
// 10. SEO — meta tags
// ============================================================
test.describe('SEO meta tags', () => {
  const seoPages = ['/', '/pricing', '/login', '/legal/mentions', '/legal/privacy'];

  for (const path of seoPages) {
    test(`${path} has meta title and description`, async ({ page }) => {
      await page.goto(path);

      const title = await page.title();
      expect(title.length).toBeGreaterThan(5);

      const desc = await page.locator('meta[name="description"]').getAttribute('content');
      expect(desc, 'The root metadata supplies a description for these pages').toBeTruthy();
      expect(desc!.length).toBeGreaterThan(10);
    });
  }
});

// ============================================================
// 11. COOKIE BANNER — appears on first visit
// ============================================================
test.describe('Cookie banner', () => {
  test('cookie banner appears on first visit', async ({ page }) => {
    await page.goto('/');
    const banner = page.locator('[data-testid="cookie-banner"]');
    await expect(banner).toBeVisible({ timeout: 5000 });
  });

  test('cookie banner can be accepted', async ({ page }) => {
    await page.goto('/');
    const banner = page.locator('[data-testid="cookie-banner"]');
    await expect(banner).toBeVisible({ timeout: 5000 });

    const acceptBtn = page.locator('[data-testid="cookie-accept"]');
    await acceptBtn.click();
    await expect(banner).not.toBeVisible({ timeout: 3000 });
  });
});

// ============================================================
// 12. SITEMAP
// ============================================================
test.describe('Sitemap', () => {
  test('sitemap.xml exists', async ({ request }) => {
    const response = await request.get('/sitemap.xml');
    // Sitemap should exist (200) or be generated
    expect([200, 304]).toContain(response.status());
    const text = await response.text();
    expect(text).toContain('xml');
  });
});
