import { test as base, expect, type Page, type Route } from '@playwright/test';

export const ACCOUNT_A = 'a0000000-0000-4000-8000-000000000001';
export const ACCOUNT_B = 'b0000000-0000-4000-8000-000000000002';
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
type Notice = { id: string; title: string; body: string | null; read: boolean; created_at: string };
export const notice = (n: number, title = `Alerte ${n}`, read = false): Notice => ({
  id: id(n), title, body: 'Analyse à examiner. Décision manuelle.', read,
  created_at: '2026-11-28T00:00:00.000Z',
});
type Preferences = { email_enabled: boolean; push_enabled: boolean; trading_signals: boolean; community_updates: boolean; marketing: boolean };
export const defaults = (): Preferences => ({ email_enabled: true, push_enabled: true, trading_signals: true, community_updates: true, marketing: false });
type Call = { path: string; method: string; account: string; body?: Record<string, unknown> };
type Override = (route: Route, call: Call) => Promise<void>;
function deferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}
export function holdResponse(json: unknown, status = 200) {
  const started = deferred();
  const release = deferred();
  const finished = deferred();
  return {
    started: started.promise,
    release: () => release.resolve(),
    finished: finished.promise,
    handle: async (route: Route) => {
      started.resolve();
      await release.promise;
      // AbortController may already have cancelled the original HTTP request.
      try { await route.fulfill({ status, json }); } finally { finished.resolve(); }
    },
  };
}

class MockServer {
  calls: Call[] = [];
  forbidden: string[] = [];
  notices: Record<string, Notice[]> = { [ACCOUNT_A]: [notice(1)], [ACCOUNT_B]: [notice(2, 'Compte B')] };
  preferences: Record<string, { preferences: Preferences; persisted: boolean }> = {
    [ACCOUNT_A]: { preferences: defaults(), persisted: true },
    [ACCOUNT_B]: { preferences: { ...defaults(), push_enabled: false }, persisted: true },
  };
  notificationGet?: Override;
  notificationPatch?: Override;
  preferenceGet?: Override;
  preferencePatch?: Override;

  snapshot(account: string) {
    const notifications = structuredClone(this.notices[account] ?? []);
    return { notifications, unread: notifications.filter((item) => !item.read).length };
  }
  acknowledge(call: Call) {
    this.notices[call.account] = (this.notices[call.account] ?? []).map((item) => (
      call.body?.all === true || (call.body?.ids as string[] | undefined)?.includes(item.id)
        ? { ...item, read: true } : item
    ));
  }
  save(call: Call) {
    const existing = this.preferences[call.account] ?? { preferences: defaults(), persisted: false };
    this.preferences[call.account] = { preferences: { ...existing.preferences, ...call.body } as Preferences, persisted: true };
    return structuredClone(this.preferences[call.account]);
  }
  async install(page: Page, initialAccount: string | null = ACCOUNT_A) {
    await page.addInitScript((account) => { (window as unknown as { __midasTestInitialAccount: string | null }).__midasTestInitialAccount = account; }, initialAccount);
    await page.route('**/*', async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin !== 'http://127.0.0.1:3092') {
        this.forbidden.push(`${request.method()} ${url.origin}${url.pathname}`);
        await route.abort(); return;
      }
      if (!url.pathname.startsWith('/api/')) { await route.continue(); return; }
      if (!['/api/notifications', '/api/notifications/preferences'].includes(url.pathname)) {
        this.forbidden.push(`${request.method()} ${url.pathname}`);
        await route.abort(); return;
      }
      const call: Call = { path: url.pathname, method: request.method(), account: request.headers()['x-midas-account-id'] ?? '' };
      if (call.method === 'PATCH') call.body = request.postDataJSON();
      this.calls.push(call);
      if (!call.account || ![ACCOUNT_A, ACCOUNT_B].includes(call.account)) {
        await route.fulfill({ status: 409, json: { error: 'Wrong account' } }); return;
      }
      if (call.path === '/api/notifications' && call.method === 'GET') {
        if (this.notificationGet) { await this.notificationGet(route, call); return; }
        await route.fulfill({ json: this.snapshot(call.account) }); return;
      }
      if (call.path === '/api/notifications' && call.method === 'PATCH') {
        if (this.notificationPatch) { await this.notificationPatch(route, call); return; }
        this.acknowledge(call);
        await route.fulfill({ json: { ok: true } }); return;
      }
      if (call.path.endsWith('/preferences') && call.method === 'GET') {
        if (this.preferenceGet) { await this.preferenceGet(route, call); return; }
        await route.fulfill({ json: this.preferences[call.account] }); return;
      }
      if (call.path.endsWith('/preferences') && call.method === 'PATCH') {
        if (request.headers()['if-none-match'] === '*' && this.preferences[call.account]?.persisted) {
          await route.fulfill({ status: 412, json: { code: 'PREFERENCES_EXIST' } }); return;
        }
        if (this.preferencePatch) { await this.preferencePatch(route, call); return; }
        await route.fulfill({ json: this.save(call) }); return;
      }
      this.forbidden.push(`${call.method} ${call.path}`);
      await route.abort();
    });
  }
}

export const test = base.extend<{ server: MockServer }>({
  // Let Playwright manage the browser per worker; keep each scenario in a
  // fresh context so browser startup does not consume its assertion budget.
  context: async ({ browser }, provide, testInfo) => {
    testInfo.annotations.push({ type: 'browser-version', description: browser.version() });
    const context = await browser.newContext({
      baseURL: 'http://127.0.0.1:3092', viewport: testInfo.project.use.viewport,
    });
    try {
      // Playwright's configured trace recorder also instruments this context.
      await provide(context);
    } finally {
      await context.close();
    }
  },
  server: async ({}, provide) => {
    const server = new MockServer();
    await provide(server);
    expect(server.forbidden, 'No trading endpoint or external transport may be contacted').toEqual([]);
  },
});
export const bell = (page: Page) => page.getByTestId('notification-bell');
export const panel = (page: Page) => page.getByTestId('notification-panel');
export const prefs = (page: Page) => page.getByTestId('settings-notifications');
export const email = (page: Page) => prefs(page).getByRole('switch', { name: /^Email/ });
export const save = (page: Page) => page.getByTestId('notification-preferences-save');
export async function ready(page: Page) {
  await page.goto('/');
  await expect(bell(page)).toBeEnabled();
  await expect(prefs(page).getByRole('switch')).toHaveCount(5);
}
export async function openInbox(page: Page) {
  await bell(page).click();
  await expect(panel(page)).toBeVisible();
}
export async function changeAccount(page: Page, account: string | null) {
  await page.evaluate((next) => {
    const control = (window as unknown as { __midasTestAccount?: (id: string | null) => void }).__midasTestAccount;
    if (!control) throw new Error('Auth fixture not initialized');
    control(next);
  }, account);
}

export async function checkConcurrentFirstSaves({ page, server }: { page: Page; server: MockServer }) {
  server.preferences[ACCOUNT_A].persisted = false;
  const other = await page.context().newPage();
  const untouched = await page.context().newPage();
  await Promise.all([page, other, untouched].map(async (tab) => {
    await server.install(tab);
    await ready(tab);
    await expect(tab.getByTestId('notification-preferences-defaults')).toBeVisible();
  }));
  await email(page).click();
  await save(page).click();
  await expect(save(page)).toBeDisabled();
  await expect(prefs(page).getByRole('status')).toHaveText('Préférences enregistrées.');

  const push = (tab: Page) => prefs(tab).getByRole('switch', { name: /^Push/ });
  await push(other).click();
  await save(other).click();
  await expect(prefs(other).getByRole('status')).toHaveText('Préférences enregistrées.');
  await expect(email(other)).toHaveAttribute('aria-checked', 'false');
  await expect(push(other)).toHaveAttribute('aria-checked', 'false');
  expect(server.calls.filter((call) => call.method === 'PATCH').at(-1)?.body).toEqual({ push_enabled: false });

  await save(untouched).click();
  await expect(prefs(untouched).getByRole('status')).toHaveText('Préférences enregistrées.');
  await expect(email(untouched)).toHaveAttribute('aria-checked', 'false');
  await expect(push(untouched)).toHaveAttribute('aria-checked', 'false');
  await page.reload();
  await expect(email(page)).toHaveAttribute('aria-checked', 'false');
  await expect(push(page)).toHaveAttribute('aria-checked', 'false');
}

export async function checkLostFirstSave({ page, server }: { page: Page; server: MockServer }) {
  server.preferences[ACCOUNT_A].persisted = false;
  server.preferencePatch = async (route, call) => {
    server.save(call);
    await route.fulfill({ status: 500, json: { error: 'Lost receipt' } });
  };
  await server.install(page); await ready(page);
  await email(page).click(); await save(page).click();
  await expect(prefs(page).getByRole('alert')).toContainText('La sauvegarde n’a pas pu être confirmée');
  expect(server.preferences[ACCOUNT_A].preferences.email_enabled).toBe(false);
  server.preferencePatch = undefined;
  server.preferences[ACCOUNT_A].preferences.push_enabled = false;
  await email(page).click(); await save(page).click();
  await expect(prefs(page).getByRole('status')).toHaveText('Préférences enregistrées.');
  expect(server.calls.filter((call) => call.method === 'PATCH').at(-1)?.body).toEqual({ email_enabled: true });
  await expect(email(page)).toHaveAttribute('aria-checked', 'true');
  await expect(prefs(page).getByRole('switch', { name: /^Push/ })).toHaveAttribute('aria-checked', 'false');
}
