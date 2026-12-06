import { test, expect, type Page, type Route } from '@playwright/test';
import { expectIsolatedFixture } from './helpers';

test.beforeEach(async ({ baseURL }) => {
  expectIsolatedFixture(baseURL);
});

async function openPublic(page: Page, path: string) {
  await page.addInitScript(() => localStorage.setItem('midas-cookie-consent',
    JSON.stringify({ necessary: true, analytics: false, performance: false })));
  const response = await page.goto(path);
  expect(response?.status()).toBe(200);
  await expect(page.locator('h1').first()).toBeVisible();
}

test.describe('Current public links and actual CTA navigation', () => {
  for (const path of ['/', '/pricing', '/login', '/register']) {
    test(`${path} has a nonempty set of working same-origin links`, async ({ page, request, baseURL }) => {
      await openPublic(page, path);
      const links = await page.locator('a[href]').evaluateAll(elements => [...new Set(elements
        .map(element => (element as HTMLAnchorElement).href)
        .filter(href => {
          const url = new URL(href);
          return url.origin === location.origin && !url.hash;
        }))]);
      expect(links.length).toBeGreaterThan(0);
      for (const href of links) {
        const destination = new URL(href);
        expect(destination.origin).toBe(baseURL);
        const response = await request.get(href, { maxRedirects: 0 });
        if (['/dashboard', '/dashboard/paper'].includes(destination.pathname)) {
          // These account links are useful only after authentication; the
          // middleware must preserve their exact destination and refuse access.
          expect(response.status(), `${path} → ${href}`).toBe(307);
          const login = new URL('/login', baseURL);
          login.searchParams.set('next', destination.pathname);
          // Location may be relative after the isolated proxy forwards it.
          // Resolving it must still yield the exact same-origin login target.
          expect(new URL(response.headers().location, href).href).toBe(login.href);
          const loginResponse = await request.get(login.href, { maxRedirects: 0 });
          expect(loginResponse.status()).toBe(200);
          expect(loginResponse.headers()['content-type']).toContain('text/html');
        } else {
          expect(response.status(), `${path} → ${href}`).toBe(200);
          expect(response.headers()['content-type']).toContain('text/html');
        }
      }
    });
  }

  for (const [name, target, heading] of [
    ['Se connecter', '/login', 'MIDAS'],
    ['Lire l’avertissement', '/legal/disclaimer', 'Avertissement sur les risques'],
  ]) {
    test(`landing CTA ${name} reaches its current destination`, async ({ page, baseURL }) => {
      await openPublic(page, '/');
      await page.getByRole('link', { name, exact: true }).click();
      await expect(page).toHaveURL(`${baseURL}${target}`);
      await expect(page.locator('h1')).toHaveText(heading);
    });
  }

  test('landing keeps the educational account, French document, and four legal paths', async ({ page, baseURL }) => {
    const hosts = new Set<string>();
    page.on('request', request => hosts.add(new URL(request.url()).host));
    await openPublic(page, '/');
    await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
    await expect(page.getByRole('link', { name: 'Créer un compte éducatif', exact: true })).toHaveAttribute('href', '/register');
    const legal = page.getByRole('navigation', { name: 'Liens légaux' });
    await expect(legal.locator('a')).toHaveCount(4);
    await expect(legal.locator('a').nth(0)).toHaveAttribute('href', '/legal/cgu');
    await expect(legal.locator('a').nth(1)).toHaveAttribute('href', '/legal/cgv');
    await expect(legal.locator('a').nth(2)).toHaveAttribute('href', '/legal/privacy');
    await expect(legal.locator('a').nth(3)).toHaveAttribute('href', '/legal/mentions');
    expect([...hosts]).toEqual([new URL(baseURL!).host]);
  });

  test.describe('rejected login is observed without a controlling worker', () => {
    // WebKit keeps a service-worker-controlled fetch out of context.route.
    // Playwright's block replaces register() before the page script runs.
    test.use({ serviceWorkers: 'block' });
    test('a rejected fixture password stays on login and never leaves the loopback', async ({ page, baseURL }) => {
      const hosts = new Set<string>();
      const tokenPosts: string[] = [];
      const loopback = new URL(baseURL!).host;
      page.on('request', request => hosts.add(new URL(request.url()).host));
      await page.context().route(/\/auth\/v1\/token(?:\?|$)/, async (route) => {
        const request = route.request();
        if (request.method() === 'POST') tokenPosts.push(request.url());
        await route.fulfill({
          status: 400,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'invalid_grant', error_description: 'Invalid login credentials' }),
        });
      });
      await openPublic(page, '/login');
      await page.waitForLoadState('load');
      expect(await page.evaluate(() => navigator.serviceWorker?.controller ?? null)).toBeNull();
      await page.getByTestId('email-input').fill('synthetic-fixture@example.invalid');
      await page.getByTestId('password-input').fill('fixture-only-secret');
      await page.getByTestId('login-button').click();
      await expect(page.getByTestId('login-error')).toHaveText('Email ou mot de passe incorrect');
      await expect(page).toHaveURL(`${baseURL}/login`);
      expect(tokenPosts).toHaveLength(1);
      expect(new URL(tokenPosts[0]).host).toBe(loopback);
      expect([...hosts]).toEqual([loopback]);
    });
  });

  test('registration keeps its three current legal destinations', async ({ page }) => {
    await openPublic(page, '/register');
    for (const [id, href] of [['cgu-link', '/legal/cgu'], ['cgv-link', '/legal/cgv'], ['privacy-link', '/legal/privacy']]) {
      await expect(page.getByTestId(id)).toBeVisible();
      await expect(page.getByTestId(id)).toHaveAttribute('href', href);
    }
  });
});

test.describe('Local forms without account creation or external messages', () => {
  test('contact validates empty and short input in French before any POST', async ({ page }) => {
    const posts: string[] = [];
    page.on('request', request => { if (request.method() === 'POST') posts.push(request.url()); });
    await openPublic(page, '/contact');
    await page.getByRole('button', { name: 'Envoyer le message', exact: true }).click();
    for (const message of ['Le nom est requis', "L'email est requis", 'Le sujet est requis', 'Le message est requis']) {
      await expect(page.getByText(message, { exact: true })).toBeVisible();
    }
    await page.locator('#contact-name').fill('Local fixture');
    await page.locator('#contact-email').fill('local-fixture@example.invalid');
    await page.locator('#contact-subject').fill('Validation locale');
    await page.locator('#contact-message').fill('court');
    await page.getByRole('button', { name: 'Envoyer le message', exact: true }).click();
    await expect(page.getByText('Le message doit faire au moins 10 caractères', { exact: true })).toBeVisible();
    expect(posts).toEqual([]);
  });

  test('login password visibility toggles without changing its value', async ({ page }) => {
    await openPublic(page, '/login');
    const input = page.getByTestId('password-input');
    await input.fill('local-visibility-fixture');
    await expect(input).toHaveAttribute('type', 'password');
    await page.getByTestId('toggle-password').click();
    await expect(input).toHaveAttribute('type', 'text');
    await expect(input).toHaveValue('local-visibility-fixture');
    await page.getByTestId('toggle-password').click();
    await expect(input).toHaveAttribute('type', 'password');
    await expect(input).toHaveValue('local-visibility-fixture');
  });

  test('forgot-password stays disabled until hydration and rejects invalid email locally', async ({ page, baseURL }) => {
    const posts: string[] = [];
    const pageErrors: string[] = [];
    page.on('request', request => { if (request.method() === 'POST') posts.push(request.url()); });
    page.on('pageerror', error => pageErrors.push(error.message));
    await page.addInitScript(() => localStorage.setItem('midas-cookie-consent',
      JSON.stringify({ necessary: true, analytics: false, performance: false })));

    let releaseScripts!: () => void;
    const scriptsReleased = new Promise<void>(resolve => { releaseScripts = resolve; });
    let blockedScripts = 0;
    const delayNextScripts = async (route: Route) => {
      if (route.request().resourceType() === 'script') {
        blockedScripts += 1;
        await scriptsReleased;
      }
      await route.continue();
    };
    await page.route('**/_next/static/**', delayNextScripts);
    const input = page.getByTestId('forgot-email-input');
    const submit = page.getByTestId('forgot-submit');

    try {
      // Deliberately held scripts prevent load/DOMContentLoaded from completing.
      const response = await page.goto('/forgot-password', { waitUntil: 'commit' });
      expect(response?.status()).toBe(200);
      await expect.poll(() => blockedScripts).toBeGreaterThan(0);
      await expect(input).toBeDisabled();
      await expect(submit).toBeDisabled();
      await expect(input).toHaveValue('');
      await expect(input).toHaveAttribute('required', '');

      releaseScripts();
      await expect(input).toBeEnabled();
      await expect(submit).toBeDisabled();
      // Fill once: losing the value or failing to update React state must fail.
      await input.fill('not-an-email');
      await expect(input).toHaveValue('not-an-email');
      await expect(submit).toBeEnabled();
      expect(await input.evaluate(element => (element as HTMLInputElement).checkValidity())).toBe(false);
      await submit.click();
      await expect(input).toHaveValue('not-an-email');
      await expect(page).toHaveURL(`${baseURL}/forgot-password`);
      expect(posts).toEqual([]);
      await page.locator('a[href="/login"]').first().click();
      await expect(page).toHaveURL(`${baseURL}/login`);
      await expect(page.getByTestId('login-button')).toBeVisible();
      expect(posts).toEqual([]);
      expect(pageErrors).toEqual([]);
    } finally {
      releaseScripts();
      await page.unrouteAll({ behavior: 'wait' });
    }
  });

  test('registration displays and stores a synthetic referral without creating an account', async ({ page }) => {
    await openPublic(page, '/register?ref=midas-local-fixture');
    await expect(page.getByText('Code de parrainage : midas-local-fixture', { exact: true })).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem('midas_referral_code'))).toBe('midas-local-fixture');
  });

  test('anonymous educational onboarding reaches login without completing an account', async ({ page, baseURL }) => {
    const completions: string[] = [];
    page.on('request', request => {
      if (new URL(request.url()).pathname === '/api/onboarding/complete') completions.push(request.method());
    });
    await openPublic(page, '/onboarding');
    await expect(page.locator('h1')).toHaveText('Comprendre les marchés avec MIDAS');
    await expect(page.locator('main')).toContainText('Aucune connexion d’exchange, aucune clé API et aucun ordre réel.');
    await expect(page.locator('input')).toHaveCount(0);
    await page.getByTestId('activate-midas').click();
    const target = new URL('/login', baseURL!);
    target.searchParams.set('next', '/dashboard');
    await expect(page).toHaveURL(target.href);
    await expect(page.getByTestId('login-button')).toBeVisible();
    await expect(page.locator('aside')).toHaveCount(0);
    expect(completions).toEqual([]);
  });
});

test.describe('Current public appearance contracts', () => {
  for (const path of ['/', '/pricing', '/login', '/status']) {
    test(`${path} renders without the retired particle canvases`, async ({ page }) => {
      await openPublic(page, path);
      await expect(page.locator('#midas-particles, #midas-particles-dashboard, #tsparticles')).toHaveCount(0);
    });
  }

  for (const [theme, variable, background] of [
    ['dark', '#06080F', 'rgb(6, 8, 15)'], ['oled', '#000000', 'rgb(0, 0, 0)'],
    ['light', '#F5F5F0', 'rgb(245, 245, 240)'],
  ]) {
    test(`saved ${theme} theme initializes the actual CSS variables`, async ({ page }) => {
      await page.addInitScript(value => localStorage.setItem('midas-theme', value), theme);
      await openPublic(page, '/login');
      const readBackground = () => page.evaluate(() => {
        const value = getComputedStyle(document.documentElement)
          .getPropertyValue('--bg-primary').trim().toUpperCase();
        // CSS optimization may serialize an equivalent six-digit color as #RGB.
        return /^#[0-9A-F]{3}$/.test(value)
          ? `#${[...value.slice(1)].map(channel => channel + channel).join('')}` : value;
      });
      await expect.poll(readBackground).toBe(variable);
      expect(await page.locator('html').getAttribute('data-theme')).toBe(theme === 'dark' ? null : theme);
      await expect(page.locator('div.min-h-screen').first()).toHaveCSS('background-color', background);
      await page.reload();
      await expect.poll(readBackground).toBe(variable);
    });
  }

  test('the landing retains its explicit dark background and visible educational copy', async ({ page }) => {
    await openPublic(page, '/');
    await expect(page.locator('main')).toHaveCSS('background-color', 'rgb(6, 8, 15)');
    expect(await page.locator('main').innerText()).not.toMatch(/Lorem ipsum|TODO|\\u[0-9a-f]{4}/i);
  });
});

test.describe('Current legal copy is rendered, without legal certification', () => {
  const pages = [
    { path: '/legal/mentions', heading: 'Mentions Legales', fragments: ['PURAMA SASU', 'SIRET : 941 200 105 00011', 'contact@purama.dev'] },
    { path: '/legal/privacy', heading: 'Politique de Confidentialité', fragments: ['PURAMA SASU', 'rectification, effacement', 'CNIL', 'aucune clé'] },
    { path: '/legal/cgu', heading: 'Conditions Générales d’Utilisation', fragments: ['PURAMA SASU', 'aucune exécution', 'aucun abonnement propre'] },
    { path: '/legal/cgv', heading: 'Conditions Générales de Vente', fragments: ['PURAMA SASU', 'Aucun abonnement MIDAS distinct', 'simulation éducative'] },
  ];
  for (const { path, heading, fragments } of pages) {
    test(`${path} displays the current publisher and service statements`, async ({ page }) => {
      await openPublic(page, path);
      const actualHeading = (await page.locator('h1').innerText()).replaceAll("'", '’');
      expect(actualHeading).toBe(heading);
      const visibleText = await page.locator('body').innerText();
      for (const fragment of fragments) expect(visibleText).toContain(fragment);
    });
  }
});

test.describe('Real cookie choices persist only the local anonymous preference', () => {
  const choices = [
    { choice: 'accept', analytics: true, performance: true },
    { choice: 'refuse', analytics: false, performance: false },
    { choice: 'custom', analytics: true, performance: false },
  ];
  for (const { choice, analytics, performance } of choices) {
    test(`${choice} persists the exact preferences and remains dismissed after reload`, async ({ page, baseURL }) => {
      await page.goto('/');
      await expect(page.getByTestId('cookie-banner')).toBeVisible();
      const synced = page.waitForResponse(response => response.request().method() === 'POST' &&
        response.url() === `${baseURL}/api/legal/cookie-consent`);
      if (choice === 'custom') {
        await page.getByTestId('cookie-customize-toggle').click();
        await page.getByTestId('cookie-analytics-toggle').click();
        await page.getByTestId('cookie-save-custom').click();
      } else {
        await page.getByTestId(`cookie-${choice}`).click();
      }
      const response = await synced;
      expect(response.request().postDataJSON()).toEqual({ mesure: analytics, marketing: performance });
      expect(response.status()).toBe(200);
      expect(await response.json()).toEqual({ ok: true, synced: false });
      await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('midas-cookie-consent')!)))
        .toEqual({ necessary: true, analytics, performance });
      await expect(page.getByTestId('cookie-banner')).toHaveCount(0);
      await page.reload();
      // The component intentionally waits 1000ms before showing a missing choice.
      await page.waitForTimeout(1250);
      await expect(page.getByTestId('cookie-banner')).toHaveCount(0);
    });
  }
});
