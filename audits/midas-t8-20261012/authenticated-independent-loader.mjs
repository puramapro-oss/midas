// Separate execution after T1 baseline failed. Never converts that failure into success.
import { registerHooks } from 'node:module';
const runner = 'file:///Users/matissdornier/purama/midas/.worktrees/midas-t1-integration-20261012/tests/authenticated/run-local.mjs';
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (context.parentURL === runner && specifier === './browser-acceptance.mjs') {
      return { url: new URL('./authenticated-independent-entry.mjs', import.meta.url).href, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});
