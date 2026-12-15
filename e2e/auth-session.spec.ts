import { test, expect } from '@playwright/test';
import { expectIsolatedFixture } from './helpers';
import { isolatedSessionCookie } from './isolated-session';

// Anonymous local preference checks, not proof of an authenticated session or revocation.
test.describe('Anonymous auth preferences', () => {
  test.beforeEach(async ({ page }) => {
    // Pre-accept cookies to prevent banner from overlaying the form
    await page.goto('/login');
    await page.evaluate(() => {
      localStorage.setItem('midas-cookie-consent', JSON.stringify({ essential: true, analytics: true, marketing: true }));
    });
    await page.reload();
    await page.waitForLoadState('domcontentloaded');
  });

  test('login page shows "Rester connecte" checkbox', async ({ page }) => {
    const checkbox = page.locator('[data-testid="remember-me-checkbox"]');
    await expect(checkbox).toBeVisible();
    // Default: unchecked
    await expect(checkbox).not.toBeChecked();
  });

  test('remember-me checkbox toggles correctly', async ({ page }) => {
    const checkbox = page.locator('[data-testid="remember-me-checkbox"]');
    await expect(checkbox).not.toBeChecked();
    await checkbox.check();
    await expect(checkbox).toBeChecked();
    await checkbox.uncheck();
    await expect(checkbox).not.toBeChecked();
  });

  test('remember-me checkbox is near login button and Google button', async ({ page }) => {
    // Checkbox should be visible alongside other login elements
    await expect(page.locator('[data-testid="remember-me-label"]')).toBeVisible();
    await expect(page.locator('[data-testid="login-button"]')).toBeVisible();
    await expect(page.locator('[data-testid="google-button"]')).toBeVisible();
  });

  test('login stores remember-me preference in localStorage', async ({ page }) => {
    // Check remember me
    await page.locator('[data-testid="remember-me-checkbox"]').check();

    // Fill valid credentials (won't actually authenticate but will store prefs)
    await page.locator('[data-testid="email-input"]').fill('test@purama.dev');
    await page.locator('[data-testid="password-input"]').fill('testpassword123');
    await page.locator('[data-testid="login-button"]').click();

    // Verify localStorage was set
    await expect.poll(() => page.evaluate(() => localStorage.getItem('midas_remember'))).toBe('true');

    await expect.poll(() => page.evaluate(() => sessionStorage.getItem('midas_session_valid'))).toBe('true');

    // Forced logout should be cleared
    const forcedLogout = await page.evaluate(() => localStorage.getItem('midas_forced_logout'));
    expect(forcedLogout).toBeNull();
  });

  test('login without remember-me stores false preference', async ({ page }) => {
    // Don't check remember me (default unchecked)
    await page.locator('[data-testid="email-input"]').fill('test@purama.dev');
    await page.locator('[data-testid="password-input"]').fill('testpassword123');
    await page.locator('[data-testid="login-button"]').click();

    await expect.poll(() => page.evaluate(() => localStorage.getItem('midas_remember'))).toBe('false');
  });

  test('synthetic forced-logout marker persists on the anonymous login page', async ({ page }) => {
    // Go to dashboard (will be redirected to login if not authenticated)
    await page.goto('/dashboard');

    // Set the marker directly. This does not exercise UserMenu or server signout.
    await page.goto('/login');

    // Simulate forced logout flag being set (as handleLogout does)
    await page.evaluate(() => {
      localStorage.setItem('midas_forced_logout', 'true');
      localStorage.removeItem('midas_remember');
      sessionStorage.removeItem('midas_session_valid');
    });

    // Verify the flag persists
    await expect.poll(() => page.evaluate(() => localStorage.getItem('midas_forced_logout'))).toBe('true');

    // Verify we're on login page
    await expect(page).toHaveURL(/\/login/);
    await expect(page.locator('[data-testid="login-button"]')).toBeVisible();
  });

  test('forced-logout marker leaves anonymous login visible after reload', async ({ page }) => {
    // Set the forced logout flag
    await page.evaluate(() => {
      localStorage.setItem('midas_forced_logout', 'true');
    });

    // Reload the page
    await page.reload();

    // Should still be on login, not auto-redirected
    await expect(page.locator('[data-testid="login-button"]')).toBeVisible();
    await expect(page.locator('[data-testid="remember-me-checkbox"]')).toBeVisible();
  });

  test('false remember-me preference clears when its local session marker is missing', async ({ page }) => {
    // Simulate: user logged in without remember-me, browser was closed (sessionStorage cleared)
    await page.evaluate(() => {
      localStorage.setItem('midas_remember', 'false');
      // sessionStorage.midas_session_valid is NOT set (simulates browser close)
    });

    // Reload — useAuth should detect no session marker and clear auth
    await page.reload();
    await page.waitForLoadState('networkidle');

    // The remember flag should be cleared after session expiry
    const remember = await page.evaluate(() => localStorage.getItem('midas_remember'));
    expect(remember).toBeNull();
  });

  test('true remember-me preference survives page reload with a synthetic local marker', async ({ page }) => {
    // Simulate: user logged in with remember-me
    await page.evaluate(() => {
      localStorage.setItem('midas_remember', 'true');
      sessionStorage.setItem('midas_session_valid', 'true');
      localStorage.removeItem('midas_forced_logout');
    });

    // Reload the page
    await page.reload();
    await page.waitForLoadState('networkidle');

    // midas_remember should still be 'true'
    const remember = await page.evaluate(() => localStorage.getItem('midas_remember'));
    expect(remember).toBe('true');
  });
});

test('signing out clears the synthetic session and closes the dashboard', async ({ page, baseURL }) => {
  expectIsolatedFixture(baseURL);
  expect(baseURL).toBe('https://127.0.0.1:4612');
  const sessionCookie = isolatedSessionCookie();
  await page.context().addCookies([sessionCookie]);
  await page.route('https://127.0.0.1:4612/auth/v1/logout**', (route) => route.fulfill({ status: 204 }));
  await page.addInitScript(() => {
    localStorage.setItem('midas-intro-seen', '1');
    sessionStorage.setItem('midas_affirmation_shown', '1');
  });
  await page.goto('/dashboard/settings');
  const hasSessionCookie = async () => (await page.context().cookies()).some(({ name }) => name === sessionCookie.name);
  expect(await hasSessionCookie()).toBe(true);

  await page.getByTestId('user-menu-trigger').click();
  await page.getByTestId('signout-button').click();
  await expect(page).toHaveURL(/\/login(?:\?|$)/);
  expect(await hasSessionCookie()).toBe(false);

  await page.goto('/dashboard');
  await expect(page).toHaveURL(/\/login\?next=/);
});
