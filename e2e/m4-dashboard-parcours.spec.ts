import { test, expect } from '@playwright/test';

/**
 * Mission M4 — Dashboard + parcours E2E.
 *
 * Contexte : aucune spec existante dans ce repo ne crée de session authentifiée
 * réelle (confirmé par grep sur e2e/* et playwright.config.ts — ni
 * signInWithPassword, ni storageState, ni TEST_USER_*). `middleware.ts` protège
 * /dashboard/* via `supabase.auth.getUser()`, qui revalide toujours le JWT en
 * réseau contre auth.purama.dev (comportement Supabase SSR volontaire, pas un
 * bug) — impossible à contourner sans un vrai compte Supabase, hors scope ici
 * (secrets réels, effet de bord sur un service partagé). Ces specs couvrent
 * donc le contrat au niveau gate/API, déterministe et sans dépendance réseau
 * pour tout ce qui est protégé. Le calcul métier réel (ouverture/clôture paper
 * trading) est couvert par src/lib/trading/paper-trading.test.ts (mocks purs).
 */

const PROTECTED_PAGES = [
  '/dashboard/markets',
  '/dashboard/backtesting',
  '/dashboard/paper',
  '/dashboard/settings',
];

test.describe('M4 — Onboarding → compte simulé → dashboard (contrat auth)', () => {
  test('onboarding est public et affiche le CTA d\'activation', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));

    const res = await page.goto('/onboarding');
    expect(res?.status()).toBeLessThan(400);
    await expect(page.locator('[data-testid="activate-midas"]')).toBeVisible();
    expect(errors).toEqual([]);
  });

  for (const path of PROTECTED_PAGES) {
    test(`${path} redirige vers /login?next=... quand non-authentifié`, async ({ page }) => {
      await page.goto(path);
      await expect(page).toHaveURL(/\/login\?next=/);
    });
  }

  test('settings/exchanges est neutralisé (NIYAMA) vers /dashboard/help, qui redemande l\'auth', async ({ page }) => {
    // EDUCATION_ONLY_PAGE_PREFIXES redirige d'abord vers /dashboard/help (1er
    // hop, indépendant de l'auth) — mais /dashboard/help est lui-même une page
    // protégée, donc la chaîne complète non-authentifiée finit sur /login.
    await page.goto('/dashboard/settings/exchanges');
    await expect(page).toHaveURL(/\/login\?next=.*dashboard.*help/);
  });
});

test.describe('M4 — API paper trading (ouverture/clôture) : contrat auth + méthodes', () => {
  test('GET /api/paper/trades sans auth → 401', async ({ request }) => {
    const res = await request.get('/api/paper/trades');
    expect(res.status()).toBe(401);
  });

  test('POST /api/paper/trades sans auth → 401 (avant toute validation Zod)', async ({ request }) => {
    const res = await request.post('/api/paper/trades', {
      data: { pair: 'BTC/USDT', side: 'buy', quoteAmount: 1000 },
    });
    expect(res.status()).toBe(401);
    const body = await res.json();
    expect(body.error).toBeTruthy();
  });

  test('POST /api/paper/trades avec body invalide sans auth → reste 401 (auth avant Zod)', async ({ request }) => {
    const res = await request.post('/api/paper/trades', {
      data: { pair: 'pas-une-paire-valide', side: 'hodl' },
    });
    expect(res.status()).toBe(401);
  });

  test('POST /api/paper/trades/:id/close sans auth → 401', async ({ request }) => {
    const res = await request.post('/api/paper/trades/00000000-0000-0000-0000-000000000000/close');
    expect(res.status()).toBe(401);
  });

  test('GET /api/paper/trades/:id/close (méthode non supportée) → 405', async ({ request }) => {
    const res = await request.get('/api/paper/trades/00000000-0000-0000-0000-000000000000/close');
    expect(res.status()).toBe(405);
  });
});

test.describe('M4 — API backtesting : contrat auth', () => {
  test('POST /api/backtest/run sans auth → 401', async ({ request }) => {
    const res = await request.post('/api/backtest/run', {
      data: {
        pair: 'BTC/USDT',
        startDate: '2026-01-01',
        endDate: '2026-02-01',
        strategy: 'momentum',
      },
    });
    expect(res.status()).toBe(401);
  });
});

test.describe('M4 — API données marché (publiques, pédagogiques — providers réels gratuits sans clé)', () => {
  test('GET /api/market/prices → 200 avec objet prices', async ({ request }) => {
    const res = await request.get('/api/market/prices');
    // Providers externes réels (CoinGecko) : on tolère un échec amont ponctuel
    // (502/504 déjà gérés explicitement par la route) sans faire échouer le
    // contrat de forme, mais le succès doit avoir la forme attendue.
    expect([200, 502, 504]).toContain(res.status());
    if (res.status() === 200) {
      const body = await res.json();
      expect(typeof body.prices).toBe('object');
    }
  });

  test('GET /api/market/pairs → 200 avec paires Binance statiques', async ({ request }) => {
    const res = await request.get('/api/market/pairs');
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.pairs.binance).toContain('BTC/USDT');
  });

  test('GET /api/market/candles sans paramètre pair → 400', async ({ request }) => {
    const res = await request.get('/api/market/candles');
    expect(res.status()).toBe(400);
  });

  test('GET /api/market/candles avec paire valide → 200 ou 503 (jamais de donnée inventée)', async ({ request }) => {
    const res = await request.get('/api/market/candles?pair=BTC/USDT&timeframe=1h&limit=10');
    expect([200, 503]).toContain(res.status());
    if (res.status() === 200) {
      const body = await res.json();
      expect(Array.isArray(body.candles)).toBe(true);
      expect(body.candles.length).toBeLessThanOrEqual(10);
    }
  });
});
