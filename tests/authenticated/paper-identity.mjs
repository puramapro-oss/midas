// PM05 transport fixture. A genuine POST commits in PostgreSQL; only its
// AbortSignal is detached in this test page so a late body can actually arrive.
// Native cancellation is covered separately. No production Auth hook is mocked.
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { expect } from '@playwright/test';

const base = 'https://127.0.0.1:4612';
export function paperIdentity({ page, backend, barrier, row, call, count, endpoint, login, logout }) {
  const context = page.context();
  let companion, originalFetchInstalled = false, frozen = false, received, submitted;
  let active, beforeCount, spec, refreshes = 0;
  const refreshListener = request => {
    if (request.url().includes('/auth/v1/token?grant_type=refresh_token')) refreshes++;
  };
  async function restore() {
    context.off('request', refreshListener);
    if (frozen) {
      await page.clock.setSystemTime(new Date());
      await page.clock.resume(); frozen = false;
    }
    if (originalFetchInstalled && !page.isClosed()) {
      await page.evaluate(() => { window.fetch = window.__pm05OriginalFetch; delete window.__pm05OriginalFetch; });
      originalFetchInstalled = false;
    }
    await companion?.close(); companion = undefined;
  }
  return {
    restore,
    async submission() {
      await expect.poll(() => Boolean(submitted), { timeout: 15000 }).toBe(true);
      return submitted;
    },
    async holdMutation(caseSpec, target) {
      active = target; spec = caseSpec; beforeCount = count(); received = undefined; submitted = undefined;
      companion = await context.newPage();
      // Playwright's clock is shared by every page in this BrowserContext.
      // paperRuntime installed it before navigation; do not reinstall it here.
      companion.on('pageerror', error => row.pageErrors.push(error.message));
      companion.on('console', message => { if (message.type() === 'error') row.consoleErrors.push(message.text()); });
      await companion.goto(base + '/dashboard/paper');
      await expect(companion.getByTestId('paper-stat-total')).not.toHaveText('—');
      // One binding per test page; report timestamps on Node's real clock even
      // when expiry tests pause browser timers (including the SDK refresh timer).
      if (!await page.evaluate(() => typeof window.__pm05Received === 'function')) {
        await page.exposeFunction('__pm05Received', observation => { received = { ...observation, at: Date.now() }; });
        await page.exposeFunction('__pm05Submitted', observation => { submitted = observation; });
      }
      await page.evaluate(pathname => {
        const original = window.fetch;
        window.__pm05OriginalFetch = original;
        window.fetch = async (input, options = {}) => {
          if (String(input) !== pathname || options.method !== 'POST') return original(input, options);
          // WebKit may not emit a context request event for a held SW fetch in
          // a background tab. Observe the actual call, not a reconstructed intent.
          // The held server receipt and independent SQL oracle still prove execution.
          await window.__pm05Submitted({ method: options.method, path: String(input), body: JSON.parse(options.body ?? '{}') });
          const response = await original(input, { ...options, signal: undefined });
          const json = response.json.bind(response);
          response.json = async () => {
            const body = await json();
            await window.__pm05Received({ status: response.status, consumed: true });
            return body;
          };
          return response;
        };
      }, endpoint(target));
      originalFetchInstalled = true;
      if (caseSpec.transition === 'expire_without_refresh') {
        // Real JWT120 expiry, unchanged GoTrue rotation. Pausing test clocks
        // deliberately prevents automatic refresh; no request is forged/blocked.
        // pauseAt cannot rewind a running context clock. Select a future browser
        // timestamp, pause once for both tabs, then align Date to real wall time
        // without firing timers. Server JWT expiration remains completely real.
        frozen = true;
        await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
        await page.clock.setSystemTime(new Date());
        refreshes = 0; context.on('request', refreshListener);
      }
      return barrier.arm('POST', endpoint(target));
    },
    async transitionIdentity(transition, target) {
      let expiry = {};
      if (transition === 'expire_without_refresh') {
        const packed = (await context.cookies()).filter(c => /auth-token(?:\.\d+)?$/.test(c.name))
          .sort((a, b) => a.name.localeCompare(b.name)).map(c => c.value).join('');
        assert.ok(packed.startsWith('base64-'));
        const session = JSON.parse(Buffer.from(packed.slice(7), 'base64url').toString());
        const claims = JSON.parse(Buffer.from(session.access_token.split('.')[1], 'base64url').toString());
        assert.equal(claims.sub, target.userId);
        const remaining = claims.exp * 1000 + 2000 - Date.now();
        assert.ok(remaining > 0 && remaining < 150000);
        console.log('LOCAL_PM05_WAIT_REAL_EXPIRY', row.name, spec.id, Math.ceil(remaining / 1000));
        await delay(remaining);
        // Keep timers paused but let receipt freshness checks see real wall time.
        await page.clock.setSystemTime(new Date());
        const probe = await call('/api/paper/trades');
        assert.equal(probe.status, 401);
        assert.equal(refreshes, 0);
        expiry = { authenticatedProbeStatus: probe.status, authExpired: true,
          expiryFixture: 'real server expiry; SDK timers paused before creation; NO logout, cookie clearing or identity event' };
        return { identityChangedAt: Date.now(), ...expiry };
      }
      await logout(companion);
      await expect(page.getByTestId('paper-page')).toHaveCount(0);
      if (transition === 'switch_to_b') {
        await login(backend.users[1], companion, true);
        await expect(page.getByTestId('paper-stat-total')).toHaveText('2');
      }
      return { identityChangedAt: Date.now(), ...expiry };
    },
    async releaseAndObserve(hold, transition, target) {
      const recorded = barrier.observations.at(-1);
      assert.equal(recorded.outcome, 'HELD');
      assert.equal(recorded.path, endpoint(target));
      await delay(2); // strict timestamp ordering, not a readiness heuristic
      hold.release();
      await expect.poll(() => recorded.outcome).toBe('DELIVERED_AFTER_RELEASE');
      await expect.poll(() => received?.consumed).toBe(true);
      const visible = await page.locator('[data-testid^="paper-row-"]').evaluateAll(elements =>
        elements.filter(el => el.getBoundingClientRect().width > 0).map(el => el.dataset.testid.slice('paper-row-'.length)));
      const aTrades = (await backend.admin.query('SELECT id FROM public.trades WHERE user_id=$1', [target.userId])).rows.map(t => t.id);
      const pending = await page.evaluate(id => {
        const raw = sessionStorage.getItem('midas-paper-pending-v1:' + encodeURIComponent(id));
        if (!raw) return null;
        const value = JSON.parse(raw);
        return { ownerId: value.ownerId, open: value.open?.operation_id ?? null, closes: value.closes.map(t => t.id) };
      }, target.userId);
      assert.ok(pending);
      let currentUserId = null;
      if (spec.transition === 'switch_to_b') {
        const snapshot = await call('/api/paper/trades');
        assert.equal(snapshot.status, 200);
        const owners = [...new Set(snapshot.body.trades.map(t => t.user_id))];
        assert.equal(owners.length, 1); currentUserId = owners[0];
      } else {
        await expect(page.getByText('Session expirée.', { exact: false }).first()).toBeVisible();
        assert.equal((await call('/api/paper/trades')).status, 401);
      }
      return { ...transition, transport: { method: recorded.method, path: recorded.path, outcome: recorded.outcome },
        fixture: 'real two-tab SDK identity change; held POST AbortSignal detached in test transport only',
        committedAt: Date.parse(recorded.capturedAt), deliveredAt: Date.parse(recorded.releasedAt),
        browserReceivedAt: received.at, browserReceived: received.consumed, responseStatus: received.status,
        requestUserId: active.userId, requestCount: count() - beforeCount, automaticMutations: count() - beforeCount - 1,
        confirmationForA: await page.getByText(/Position simulée enregistrée\.|Clôture simulée confirmée\./).isVisible(),
        visibleATradeIds: visible.filter(id => aTrades.includes(id)), currentUserId,
        pendingOwnerId: pending.ownerId, pendingId: target.mutation === 'open' ? pending.open : pending.closes.find(id => id === target.tradeId),
        ...(spec.transition === 'expire_without_refresh' ? { refreshRequests: refreshes } : {}) };
    },
  };
}
