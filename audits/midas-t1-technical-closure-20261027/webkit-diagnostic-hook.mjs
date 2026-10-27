// Diagnostic rerun of WebKit only; no assertion, timer, or product change.
import { registerHooks } from 'node:module';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';

registerHooks({
  load(url, context, nextLoad) {
    const loaded = nextLoad(url, context);
    if (url.endsWith('/tests/authenticated/browser-acceptance.mjs')) {
      const source = String(loaded.source);
      assert.equal(createHash('sha256').update(source).digest('hex'), 'b1fb7738aee027854429ac0c261527e7651e97fc3299ce43c2455481897da1db');
      return { ...loaded, source: source.replace("[['Desktop Chrome', chromium], ['iPhone 14', webkit]]", "[['iPhone 14', webkit]]") };
    }
    if (url.endsWith('/tests/authenticated/paper-runtime.mjs')) {
      const source = String(loaded.source);
      assert.equal(createHash('sha256').update(source).digest('hex'), '1520ddda60c684bc654671a56e8379d7ecf55de7c1259ebc752dfc8e049e1723');
      const before = `    await targetPage.getByTestId('login-button').click();`;
      const after = `    const observation = await targetPage.locator('form').evaluate(form => {
      const props = el => el?.[Object.keys(el ?? {}).find(k => k.startsWith('__reactProps'))];
      const email = form.querySelector('[data-testid="email-input"]');
      const password = form.querySelector('[data-testid="password-input"]');
      return { formHydrated: typeof props(form)?.onSubmit === 'function',
        emailStateMatches: props(email)?.value === email?.value,
        passwordStateMatches: props(password)?.value === password?.value,
        buttonDisabled: form.querySelector('button[type="submit"]')?.disabled,
        visibility: document.visibilityState };
    });
    (row.paperLoginDiagnostics ??= []).push(observation);
    console.log('PAPER_LOGIN_READINESS', row.name, JSON.stringify(observation));
    await targetPage.getByTestId('login-button').click();`;
      assert.equal(source.split(before).length, 2);
      return { ...loaded, source: source.replace(before, after) };
    }
    return loaded;
  },
});
