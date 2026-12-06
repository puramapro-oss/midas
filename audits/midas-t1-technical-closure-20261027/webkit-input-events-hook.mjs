// Focused WebKit paper qualification; preserve actual clicks and all financial oracles.
import { registerHooks } from 'node:module';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';

registerHooks({
  load(url, context, nextLoad) {
    const loaded = nextLoad(url, context);
    if (url.endsWith('/tests/authenticated/browser-acceptance.mjs')) {
      const source = String(loaded.source);
      assert.equal(createHash('sha256').update(source).digest('hex'), 'b1fb7738aee027854429ac0c261527e7651e97fc3299ce43c2455481897da1db');
      const focused = source.replace("[['Desktop Chrome', chromium], ['iPhone 14', webkit]]", "[['iPhone 14', webkit]]");
      const start = focused.indexOf('      const seen = new Set();');
      const end = focused.indexOf('      row.loginNavigation = [];');
      assert.ok(start > 0 && end > start);
      const body = focused.slice(0, start) + `      report.mode = 'focused-webkit-paper-diagnostic';
      row.reused = 'Critical/security/browser flow: e2e-v6.json and e2e-webkit-diagnostic.json; not rerun.';
      await paperRuntime({ page, backend, fixtures, redis, row, call, barrier });
` + focused.slice(end);
      return { ...loaded, source: body.replace("firstAfterLoginMs: row.samples[0],", "firstAfterLoginMs: null,") };
    }
    if (url.endsWith('/tests/authenticated/paper-runtime.mjs')) {
      const source = String(loaded.source);
      assert.equal(createHash('sha256').update(source).digest('hex'), '1520ddda60c684bc654671a56e8379d7ecf55de7c1259ebc752dfc8e049e1723');
      const fill = `    await targetPage.getByTestId('email-input').fill(user.email);`;
      const tracedFill = `    await targetPage.getByTestId('email-input').evaluate(el => {
      window.__emailNode = el; window.__inputTrace = [];
      const snapshot = (stage, event) => {
        const current = document.querySelector('[data-testid="email-input"]');
        const props = current?.[Object.keys(current).find(k => k.startsWith('__reactProps'))];
        window.__inputTrace.push({ stage, type: event?.type, inputType: event?.inputType,
          trusted: event?.isTrusted, length: current?.value.length, stateLength: props?.value?.length,
          hydrated: typeof props?.onChange === 'function', sameNode: current === window.__emailNode,
          target: event?.target?.dataset?.testid, href: location.pathname });
      };
      snapshot('before-fill');
      for (const type of ['beforeinput', 'input', 'change', 'blur']) {
        document.addEventListener(type, e => snapshot('capture', e), true);
        document.addEventListener(type, e => snapshot('bubble', e));
      }
    });
    await targetPage.getByTestId('email-input').fill(user.email);
    await targetPage.getByTestId('email-input').evaluate(el => {
      const props = el[Object.keys(el).find(k => k.startsWith('__reactProps'))];
      window.__inputTrace.push({stage: 'after-email-fill', length: el.value.length,
        stateLength: props?.value?.length, sameNode: el === window.__emailNode});
    });`;
      assert.equal(source.split(fill).length, 2);
      const tracedSource = source.replace(fill, tracedFill);
      const before = `    await targetPage.getByTestId('login-button').click();`;
      const after = `    const observation = await targetPage.locator('form').evaluate((form, expected) => {
      window.__paperLoginEvents = [];
      for (const type of ['pointerdown', 'pointerup', 'click', 'submit', 'invalid'])
        document.addEventListener(type, e => window.__paperLoginEvents.push({ type, target: e.target?.dataset?.testid ?? e.target?.tagName }), { capture: true });
      const props = el => el?.[Object.keys(el ?? {}).find(k => k.startsWith('__reactProps'))];
      const email = form.querySelector('[data-testid="email-input"]');
      const password = form.querySelector('[data-testid="password-input"]');
      return { formHydrated: typeof props(form)?.onSubmit === 'function',
        inputTrace: window.__inputTrace, emailStateMatches: props(email)?.value === email?.value,
        passwordStateMatches: props(password)?.value === password?.value,
        buttonDisabled: form.querySelector('button[type="submit"]')?.disabled,
        visibility: document.visibilityState, emailMatchesExpected: email?.value === expected.email, passwordMatchesExpected: password?.value === expected.password, emailLength: email?.value.length, passwordLength: password?.value.length };
    }, { email: user.email, password: user.password });
    (row.paperLoginDiagnostics ??= []).push(observation);
    console.log('PAPER_LOGIN_READINESS', row.name, JSON.stringify(observation));
    assert.equal(observation.emailMatchesExpected, true, 'Filled email survives hydration');
    assert.equal(observation.passwordMatchesExpected, true, 'Filled password survives hydration');
    await targetPage.getByTestId('login-button').click();
    observation.afterClick = await targetPage.evaluate(() => ({ events: window.__paperLoginEvents, errors: [...document.querySelectorAll('[data-testid$="-error"]')].map(e => e.textContent), loading: document.querySelector('[data-testid="login-button"]')?.disabled }));
    console.log('PAPER_LOGIN_EVENTS', row.name, JSON.stringify(observation.afterClick));`;
      assert.equal(source.split(before).length, 2);
      return { ...loaded, source: tracedSource.replace(before, after) };
    }
    return loaded;
  },
});
