// Delta-only browser acceptance on the existing isolated Auth/SQL runner.
import { registerHooks } from 'node:module';
const runner = new URL('../../../tests/authenticated/run-local.mjs', import.meta.url).href;
registerHooks({ resolve(specifier, context, nextResolve) {
  if (context.parentURL === runner && specifier === './browser-acceptance.mjs') {
    return { url: new URL('./modes-browser.mjs', import.meta.url).href, shortCircuit: true };
  }
  return nextResolve(specifier, context);
} });
