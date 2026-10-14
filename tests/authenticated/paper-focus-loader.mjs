// Explicit delta-only diagnostic. This is not the full acceptance suite.
import { registerHooks } from 'node:module';
const runner = new URL('./run-local.mjs', import.meta.url).href;
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (context.parentURL === runner && specifier === './browser-acceptance.mjs') {
      return { url: new URL('./paper-focus.mjs', import.meta.url).href, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});
