// Passive diagnosis of unmodified login inputs; no broker or financial mutations.
import { registerHooks } from 'node:module';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
registerHooks({
  load(url, context, nextLoad) {
    const loaded = nextLoad(url, context);
    if (!url.endsWith('/tests/authenticated/browser-acceptance.mjs')) return loaded;
    const source = String(loaded.source);
    assert.equal(createHash('sha256').update(source).digest('hex'), 'b1fb7738aee027854429ac0c261527e7651e97fc3299ce43c2455481897da1db');
    let body = source;
    body = body.replace('      async function login(index) {', `      const controls = ['email-input', 'password-input', 'toggle-password', 'remember-me-checkbox', 'login-button', 'google-button'];
      let releaseScripts;
      const scriptsHeld = new Promise(resolve => { releaseScripts = resolve; });
      let blockedScripts = 0;
      const delayScripts = async route => { blockedScripts++; await scriptsHeld; await route.continue(); };
      await context.route('**/_next/static/**/*.js', delayScripts);
      try {
        await page.goto(base + '/login', { waitUntil: 'commit' });
        for (const id of controls) await expect(page.getByTestId(id)).toBeDisabled();
        await expect.poll(() => blockedScripts).toBeGreaterThan(0);
        row.ssrControlsDisabled = { count: controls.length, blockedScripts };
      } finally { releaseScripts(); }
      for (const id of controls) await expect(page.getByTestId(id)).toBeEnabled();
      await context.unroute('**/_next/static/**/*.js', delayScripts);
      row.hydratedControlsEnabled = controls.length;
      async function login(index) {`);
    const start = body.indexOf('      const seen = new Set();');
    const end = body.indexOf('      row.loginNavigation = [];');
    assert.ok(start > 0 && end > start);
    body = body.slice(0, start) + `      report.mode = 'login-hydration-regression';
      await page.getByTestId('user-menu-trigger').press('Enter');
      await page.getByTestId('signout-button').press('Enter');
      await expect(page).toHaveURL(new RegExp('/login'));
      await page.clock.install();
      row.loginInputObservations = [];
      for (let index = 0; index < 40; index++) {
        await page.goto(base + '/login?next=/dashboard/paper');
        await page.getByTestId('email-input').fill(backend.users[0].email);
        await page.getByTestId('password-input').fill(backend.users[0].password);
        const observation = await page.evaluate(expected => ({
          emailMatches: document.querySelector('[data-testid="email-input"]').value === expected.email,
          passwordMatches: document.querySelector('[data-testid="password-input"]').value === expected.password,
        }), { email: backend.users[0].email, password: backend.users[0].password });
        row.loginInputObservations.push(observation);
        console.log('LOGIN_INPUT_RETENTION', index, JSON.stringify(observation));
        assert.equal(observation.emailMatches, true, 'Actual email retained after both fill actions');
        assert.equal(observation.passwordMatches, true, 'Actual password retained after both fill actions');
      }
` + body.slice(end);
    return { ...loaded, source: body.replace("firstAfterLoginMs: row.samples[0],", "firstAfterLoginMs: null,") };
  },
});
