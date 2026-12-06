import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';
import { expectIsolatedFixture } from './helpers';
import { isolatedSessionCookie } from './isolated-session';

const RULES = ['document-title', 'html-has-lang', 'image-alt', 'button-name', 'label', 'link-name'];
const AUTHENTICATED = [
  ['/dashboard', 'Espace d’éducation MIDAS'],
  ['/dashboard/markets', 'Marchés'],
  ['/dashboard/paper', 'Paper Trading'],
  ['/dashboard/backtesting', 'Backtesting'],
  ['/dashboard/settings', 'Paramètres'],
  ['/dashboard/help', 'Centre d\'aide'],
] as const;

async function openAuthenticated(page: Page, path: string) {
  await page.context().addCookies([isolatedSessionCookie()]);
  await page.addInitScript(() => {
    localStorage.setItem('midas-intro-seen', '1');
    sessionStorage.setItem('midas_affirmation_shown', '1');
  });
  const financial: string[] = [];
  page.on('request', (request) => {
    if (request.method() !== 'POST' && request.method() !== 'PUT' && request.method() !== 'DELETE') return;
    const pathname = new URL(request.url()).pathname;
    if (/\/api\/(trade|order|exchange|wallet|stripe|withdraw|bot|signals)/.test(pathname)) financial.push(pathname);
  });
  await page.goto(path, { waitUntil: 'domcontentloaded' });
  return financial;
}

test.beforeEach(async ({ baseURL }) => {
  expectIsolatedFixture(baseURL);
  expect(baseURL).toBe('https://127.0.0.1:4612');
  expect(baseURL).not.toContain('midas.purama.dev');
});

test('a wrong synthetic token still leaves the dashboard closed', async ({ page }) => {
  await page.context().addCookies([isolatedSessionCookie('isolated-dashboard-session-wrong')]);
  await page.goto('/dashboard');
  await expect(page).toHaveURL(/\/login\?next=/);
});

test('the synthetic session opens the education dashboard without a financial account', async ({ page }) => {
  const financial = await openAuthenticated(page, '/dashboard');
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByTestId('dashboard-page')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Espace d’éducation MIDAS' })).toBeVisible();
  expect(financial).toEqual([]);
});

test('the synthetic desktop session shows the sidebar and does not sign out', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const financial = await openAuthenticated(page, '/dashboard');
  await expect(page.getByTestId('sidebar')).toBeVisible();
  await expect(page.getByTestId('signout-button')).toHaveCount(0);
  await expect(page.getByTestId('settings-signout-button')).toHaveCount(0);
  expect(financial).toEqual([]);
});

for (const [path, heading] of AUTHENTICATED) {
  test(`synthetic session keeps ${path} on the isolated origin`, async ({ page }) => {
    const financial = await openAuthenticated(page, path);
    await expect(page).toHaveURL(new RegExp(`${path.replaceAll('/', '\\/')}$`));
    await expect(page.getByRole('heading', { name: heading })).toBeVisible();
    expect(financial).toEqual([]);
  });
}

test('the synthetic user is not a super admin and cannot open admin', async ({ page }) => {
  await openAuthenticated(page, '/admin');
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByTestId('dashboard-page')).toBeVisible();
});

const EDUCATION_STOPS = [
  '/dashboard/trading', '/dashboard/signals', '/dashboard/bots', '/dashboard/copy-trading',
  '/dashboard/earn', '/dashboard/portfolio', '/dashboard/agents', '/dashboard/analysis',
  '/dashboard/wealth', '/dashboard/settings/abonnement', '/dashboard/help/connect-binance',
  '/dashboard/help/referral-wallet', '/dashboard/help/shield', '/dashboard/help/strategies',
  '/dashboard/guide', '/dashboard/referral', '/dashboard/partenaire', '/dashboard/boutique',
  '/dashboard/wallet', '/dashboard/kyc', '/dashboard/tax', '/compte/connect', '/admin/withdrawals',
] as const;

for (const path of EDUCATION_STOPS) {
  test(`synthetic session stops ${path} on help`, async ({ page }) => {
    const financial = await openAuthenticated(page, path);
    await expect(page).toHaveURL(/\/dashboard\/help$/);
    await expect(page.getByRole('heading', { name: 'Centre d\'aide' })).toBeVisible();
    expect(financial).toEqual([]);
  });
}

test('the synthetic session shows sign-out controls and does not use them', async ({ page }) => {
  await openAuthenticated(page, '/dashboard');
  await page.getByTestId('user-menu-trigger').click();
  await expect(page.getByTestId('signout-button')).toHaveText('Deconnexion');
  await openAuthenticated(page, '/dashboard/settings');
  await expect(page.getByTestId('settings-signout-button')).toHaveText('Deconnexion');
});

for (const [path] of AUTHENTICATED) {
  test(`axe relevant rules on authenticated ${path}`, async ({ page, baseURL }, testInfo) => {
    expect(baseURL).not.toContain('midas.purama.dev');
    await openAuthenticated(page, path);
    const axe = createRequire(testInfo.file)('axe-core') as { source: string };
    await page.addScriptTag({ content: axe.source });
    const violations = await page.evaluate(async (rules) => {
      const runner = (window as unknown as { axe: { run: (root: Document, options: unknown) => Promise<{ violations: unknown[] }> } }).axe;
      const result = await runner.run(document, { runOnly: { type: 'rule', values: rules }, resultTypes: ['violations'] });
      return result.violations;
    }, RULES);
    expect(violations).toEqual([]);
  });
}
