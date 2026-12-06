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
    let body = source.replace("[['Desktop Chrome', chromium], ['iPhone 14', webkit]]", "[['iPhone 14', webkit]]");
    body = body.replace('      const page = await context.newPage();', `      await context.addInitScript(() => {
        window.__loginInputTrace = [];
        const capture = (stage, event) => {
          if (!['email-input', 'password-input'].includes(event.target?.dataset?.testid)) return;
          const el = event.target;
          const props = el[Object.keys(el).find(key => key.startsWith('__reactProps'))];
          window.__loginInputTrace.push({ stage, type: event.type, target: el.dataset.testid,
            trusted: event.isTrusted, length: el.value.length, stateLength: props?.value?.length,
            hydrated: typeof props?.onChange === 'function', documentReady: document.readyState });
        };
        for (const type of ['beforeinput', 'input', 'change', 'blur']) {
          document.addEventListener(type, event => capture('capture', event), true);
          document.addEventListener(type, event => capture('bubble', event));
        }
      });
      const page = await context.newPage();`);
    const start = body.indexOf('      const seen = new Set();');
    const end = body.indexOf('      row.loginNavigation = [];');
    assert.ok(start > 0 && end > start);
    body = body.slice(0, start) + `      report.mode = 'passive-webkit-login-input-diagnostic';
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
          trace: window.__loginInputTrace,
          emailMatches: document.querySelector('[data-testid="email-input"]').value === expected.email,
          passwordMatches: document.querySelector('[data-testid="password-input"]').value === expected.password,
        }), { email: backend.users[0].email, password: backend.users[0].password });
        row.loginInputObservations.push(observation);
        console.log('PASSIVE_LOGIN_INPUT', index, JSON.stringify(observation));
        assert.equal(observation.emailMatches, true, 'Actual email retained after both fill actions');
        assert.equal(observation.passwordMatches, true, 'Actual password retained after both fill actions');
      }
` + body.slice(end);
    return { ...loaded, source: body.replace("firstAfterLoginMs: row.samples[0],", "firstAfterLoginMs: null,") };
  },
});
