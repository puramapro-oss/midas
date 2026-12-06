// T1 consumer of the transferred T3 catalog. Real UI -> HTTP -> PostgreSQL;
// only raw observations and the downstream transport are fault-injected.
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { expect } from '@playwright/test';
import { PAPER_CASES, runPaperFaultCase } from '../../audits/midas-t3-20261012/pm-faults-626a02c/cases.mjs';
import { paperIdentity } from './paper-identity.mjs';
const base = 'https://127.0.0.1:4612';

export async function paperRuntime(ctx) {
  const { page, backend, fixtures, barrier, row, call } = ctx;
  // Install before the next navigation creates the SDK/polling timers. Installing
  // only when holding the POST leaves previously created native timers running.
  await page.clock.install();
  const initialMode = fixtures.mode;
  const originalIntercept = barrier.intercept;
  const pm = { version: 1, retryAfterCapMs: 60000, disposableDatabase: true, expectedDatabase: 'midas_ci' };
  fixtures.pm = pm;
  row.paperFaults = { provenance: 'ordinary synthetic Pro identities; real UI/Auth/SQL; injected downstream faults', cases: [], notTested: PAPER_CASES.map(spec => spec.id) };
  let active, fault, firstCount, credentials;
  const count = () => barrier.requests.filter(r => r.method === 'POST' && r.path.startsWith('/api/paper/trades')).length;
  const endpoint = target => target.mutation === 'open' ? '/api/paper/trades' : `/api/paper/trades/${target.tradeId}/close`;
  async function login(user, targetPage = page, remember = false) {
    await targetPage.goto(base + '/login?next=/dashboard/paper');
    await targetPage.getByTestId('email-input').fill(user.email);
    await targetPage.getByTestId('password-input').fill(user.password);
    if (remember) await targetPage.getByTestId('remember-me-checkbox').check();
    await targetPage.getByTestId('login-button').click();
    await expect(targetPage).toHaveURL(base + '/dashboard/paper', { timeout: 30000 });
    await expect(targetPage.getByTestId('paper-stat-total')).not.toHaveText('—', { timeout: 30000 });
  }
  async function logout(targetPage = page) {
    const button = targetPage.getByTestId('user-menu-trigger');
    if (await button.isVisible()) {
      // Use the account menu's actual keyboard interaction. Toasts are non-modal:
      // keep them visible and logged, without forced pointer clicks through a
      // toast (including one still animating out after its close button).
      await button.press('Enter');
      await targetPage.getByTestId('signout-button').press('Enter');
      await expect(targetPage).toHaveURL(/\/login/);
    }
  }
  async function fillForm() {
    await page.getByTestId('paper-open-toggle').click();
    await page.getByTestId('paper-amount-input').fill('100.05');
    await page.locator('#paper-stop').fill('2'); await page.locator('#paper-target').fill('4');
  }
  pm.prepare = async spec => {
    fixtures.mode = 'available'; fault = null;
    credentials = { email: `paper-${randomUUID()}@midas-qa.invalid`, password: randomBytes(24).toString('base64url') };
    const result = await backend.request('/auth/v1/admin/users', { token: backend.serviceKey, body: { ...credentials, email_confirm: true } });
    assert.equal(result.status, 200);
    const userId = result.body.id;
    // Account B already has real Auth/profile/trades, but never visited settings.
    // Its full rollback snapshot requires that fixture row, not a weakened oracle.
    await backend.admin.query('INSERT INTO public.trading_settings(user_id) VALUES($1) ON CONFLICT(user_id) DO NOTHING', [backend.users[1].id]);
    await backend.admin.query("UPDATE public.profiles SET plan='pro',role='user',onboarding_completed=true,daily_trades_used=0,daily_trades_reset_at=now()+interval '1 day' WHERE id=$1", [userId]);
    await backend.admin.query('INSERT INTO public.trading_settings(user_id) VALUES($1)', [userId]);
    await logout(); await login(credentials, page, spec.kind === 'identity');
    const intent = { operation_id: spec.kind === 'rollback' || spec.mutation === 'close' ? randomUUID() : null,
      pair: 'BTC/USDT', side: 'buy', quoteAmount: 100.05, stopLossPct: 2, takeProfitPct: 4 };
    active = { userId, otherUserId: backend.users[1].id, kind: spec.kind, mutation: spec.mutation, intent, tradeId: null, beforeTotal: 0, restoreToken: randomUUID() };
    if (spec.mutation === 'close') {
      const opened = await call('/api/paper/trades', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(intent) });
      assert.equal(opened.status, 201, JSON.stringify(opened));
      active.tradeId = opened.body.trade_id;
      await page.getByTestId('paper-refresh').click();
      await expect(page.getByTestId('paper-close-' + active.tradeId)).toBeEnabled();
    } else if (spec.kind !== 'rollback') await fillForm();
    active.beforeTotal = Number(await page.getByTestId('paper-stat-total').innerText());
    firstCount = count();
    return active;
  };
  pm.installFault = async (spec, target) => {
    if (spec.stage === 'before_execution') {
      fixtures.mode = ({ stale_quote: 'stale', malformed_quote: 'malformed_quote', missing_crash_history: 'incomplete' })[spec.fault];
      return async () => { fixtures.mode = 'available'; };
    }
    let armed = true;
    barrier.intercept = (request, response, upstream, headers) => {
      if (!armed || request.method !== 'POST' || request.url !== endpoint(target)) return originalIntercept(request, response, upstream, headers);
      armed = false;
      barrier.requests.push({ path: request.url, method: request.method, at: new Date().toISOString() });
      const chunks = [];
      upstream.on('data', value => chunks.push(value));
      upstream.on('end', () => {
        const actual = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        fault = { applicationStatus: upstream.statusCode, receipt: actual, injectedFault: spec.fault };
        const safeHeaders = { ...headers }; delete safeHeaders['content-length']; delete safeHeaders['content-encoding'];
        const status = /^\d+$/.test(spec.fault) ? Number(spec.fault) : 200;
        if (spec.retryAfter) {
          fault.retryAfterHeader = spec.retryAfter === 'date' ? new Date(Date.now() + 5000).toUTCString()
            : spec.retryAfter === 'overflow' ? '9'.repeat(40) : spec.retryAfter === 'invalid' ? '-1' : spec.retryAfter;
          safeHeaders['retry-after'] = fault.retryAfterHeader;
        }
        fault.response = { status, body: { error: 'SYNTHETIC_DOWNSTREAM_FAULT' }, parseError: spec.fault === 'malformed' };
        if (spec.fault === 'timeout') {
          // Wait for the actual UI's AbortController; never drop before headers
          // then let a browser transparently retry the POST.
          response.writeHead(200, { ...safeHeaders, 'content-length': '10000' }); response.write('{');
          const timer = setTimeout(() => { if (!response.destroyed) response.destroy(); }, 25000);
          response.once('close', () => clearTimeout(timer));
          fault.transportOutcome = 'response_timeout';
        } else response.writeHead(status, safeHeaders).end(spec.fault === 'malformed' ? '{invalid' : JSON.stringify(fault.response.body));
      });
      return true;
    };
    return async () => { barrier.intercept = originalIntercept; };
  };
  pm.submit = async target => {
    if (target.kind === 'identity') {
      const requested = identity.submission();
      await page.getByTestId(target.mutation === 'open' ? 'paper-open-submit' : 'paper-close-' + target.tradeId).click();
      return { request: { ...await requested, userId: target.userId } };
    }
    const requested = page.context().waitForEvent('request', r => new URL(r.url()).pathname === endpoint(target) && r.method() === 'POST');
    await page.getByTestId(target.mutation === 'open' ? 'paper-open-submit' : 'paper-close-' + target.tradeId).click();
    const request = await requested;
    return { native: request, request: { method: request.method(), path: new URL(request.url()).pathname,
      userId: target.userId, body: request.postData() ? request.postDataJSON() : {} } };
  };
  pm.observe = async (first, { spec }) => {
    const form = page.getByTestId(active.mutation === 'open' ? 'paper-open-form' : 'paper-page');
    const alert = form.getByRole('alert');
    await expect(alert).toContainText(spec.stage === 'before_execution' ? 'Position non ouverte' : active.mutation === 'open' ? 'Ouverture non confirmée' : 'Clôture non confirmée', { timeout: 30000 });
    const button = page.getByTestId(active.mutation === 'open' ? 'paper-open-submit' : 'paper-reconcile-' + active.tradeId);
    await expect(button).toBeVisible();
    const total = await page.getByTestId('paper-stat-total').innerText();
    const retry = await form.evaluate(el => ({ delay: el.dataset.retryDelay === '' ? null : Number(el.dataset.retryDelay),
      notBefore: Number(el.dataset.retryNotBefore), receivedAt: Number(el.dataset.retryReceivedAt) }));
    const message = await alert.innerText();
    const observation = fault ?? { response: { status: (await first.native.response()).status(), body: await (await first.native.response()).json() } };
    return { ...observation, receivedAtMs: retry.receivedAt,
      ui: { confirmation: await page.getByText('Clôture simulée confirmée.', { exact: false }).isVisible() || await form.getByText('Position simulée enregistrée.', { exact: false }).isVisible(),
        uncertainId: spec.stage === 'before_execution' ? null : active.mutation === 'open' ? message.match(/[0-9a-f]{8}-[0-9a-f-]{27}/i)?.[0] : (await button.getAttribute('data-testid')).slice('paper-reconcile-'.length),
        manualRecoveryAvailable: await button.isVisible(), automaticMutations: count() - firstCount - 1,
        portfolioState: total === '—' ? 'unavailable' : 'previous_verified', displayedTotal: total === '—' ? null : Number(total),
        retryAfterMs: retry.delay, manualRetryNotBeforeMs: retry.notBefore } };
  };
  pm.recover = async (target, options) => {
    assert.equal(options.manual, true);
    if (options.reauthenticateAs) {
      assert.equal(options.reauthenticateAs, active.userId);
      await identity.restore(); await logout(); await login(credentials);
    }
    fixtures.mode = options.quoteMode;
    const button = page.getByTestId(target.mutation === 'open' ? 'paper-open-submit' : 'paper-reconcile-' + target.tradeId);
    await expect(button).toBeEnabled({ timeout: pm.retryAfterCapMs + 5000 });
    assert.equal(count() - firstCount, 1, 'No timer automatically retries');
    const requested = page.context().waitForEvent('request', r => new URL(r.url()).pathname === endpoint(target) && r.method() === 'POST');
    const replied = page.context().waitForEvent('response', r => new URL(r.url()).pathname === endpoint(target) && r.request().method() === 'POST');
    await button.click();
    const request = await requested, response = await replied;
    const body = await response.json();
    // Synthetic receipt only: preserve the HTTP/owner/money evidence before a
    // UI assertion can fail. Never collect Auth cookies, passwords or headers.
    row.paperFaults.lastRecovery = { case: active.mutation, status: response.status(), body,
      alerts: await page.getByRole('alert').allTextContents(),
      pending: await page.evaluate(id => sessionStorage.getItem('midas-paper-pending-v1:' + encodeURIComponent(id)), target.userId) };
    await expect(page.getByText(target.mutation === 'open' ? 'Position simulée enregistrée.' : 'Clôture simulée confirmée.', { exact: false })).toBeVisible();
    const session = await call('/api/paper/trades');
    assert.equal(session.status, 200);
    const owners = new Set(session.body.trades.map(t => t.user_id));
    // The real authenticated SQL/HTTP comparison is made again by T3's oracle.
    assert.ok(owners.size === 1 && owners.has(target.userId));
    return { request: { method: request.method(), path: new URL(request.url()).pathname, userId: target.userId, body: request.postData() ? request.postDataJSON() : {} },
      response: { status: response.status(), body }, ui: { confirmation: true, currentUserId: [...owners][0] } };
  };
  pm.verifyInjection = async (fixture, target) => {
    const log = await readFile(path.join(backend.directory, 'postgres.log'), 'utf8');
    const index = log.lastIndexOf('function public.' + fixture.name + '()');
    assert.ok(index >= 0, 'Owned trigger observed in PostgreSQL error context');
    const preceding = log.slice(Math.max(0, index - 1600), index);
    assert.match(preceding, /P0001: T3_PM_INJECTED_ATOMIC_FAILURE/);
    const definition = (await backend.admin.query('SELECT pg_get_functiondef(oid) AS ddl FROM pg_proc WHERE proname=$1', [fixture.name])).rows;
    assert.equal(definition.length, 1);
    const targetId = target.mutation === 'open' ? target.intent.operation_id : target.tradeId;
    assert.ok(definition[0].ddl.includes(target.userId) && definition[0].ddl.includes(targetId));
    return { name: fixture.name, sqlstate: 'P0001', message: 'T3_PM_INJECTED_ATOMIC_FAILURE', userId: target.userId, targetId, httpRequestCorrelated: true };
  };
  pm.restore = async token => {
    assert.equal(token, active.restoreToken);
    await identity.restore();
    barrier.intercept = originalIntercept; fixtures.mode = 'available'; await logout();
  };
  const identity = paperIdentity({ page, backend, barrier, row, call, count, endpoint, login, logout });
  for (const method of ['holdMutation', 'transitionIdentity', 'releaseAndObserve']) pm[method] = identity[method];
  // Local, owned cluster only; restore this diagnostic setting even on failure.
  assert.equal(backend.admin.connectionParameters.database, pm.expectedDatabase);
  assert.equal(backend.admin.connectionParameters.port, 5643);
  const verbosity = (await backend.admin.query('SHOW log_error_verbosity')).rows[0].log_error_verbosity;
  assert.ok(['default', 'terse', 'verbose', 'sqlstate'].includes(verbosity));
  try {
    await backend.admin.query("ALTER SYSTEM SET log_error_verbosity='verbose'");
    await backend.admin.query('SELECT pg_reload_conf()');
    const cases = ctx.paperCaseIds ? PAPER_CASES.filter(spec => ctx.paperCaseIds.includes(spec.id)) : PAPER_CASES;
    if (ctx.paperCaseIds) {
      assert.equal(cases.length, ctx.paperCaseIds.length, 'Every focused case must exist');
    }
    for (const spec of cases) {
      const started = performance.now();
      let result;
      try { result = await runPaperFaultCase(ctx, spec); }
      catch (error) { row.paperFaults.failed = spec.id; throw error; }
      row.paperFaults.cases.push({ ...result, durationMs: Math.round(performance.now() - started) });
      row.paperFaults.notTested = row.paperFaults.notTested.filter(id => id !== spec.id);
      console.log('LOCAL_PAPER_FAULT_PASS', row.name, spec.id);
    }
  } finally {
    barrier.intercept = originalIntercept; fixtures.mode = initialMode;
    await backend.admin.query(`ALTER SYSTEM SET log_error_verbosity='${verbosity}'`);
    await backend.admin.query('SELECT pg_reload_conf()');
    delete fixtures.pm;
  }
}
