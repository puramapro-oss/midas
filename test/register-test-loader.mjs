// =============================================================================
// MIDAS — Test loader bootstrap
// Enregistre le hook de résolution `@/` pour que `node --test` (test:unit)
// résolve les mêmes alias que tsconfig/webpack/vite, sans dupliquer les
// imports en relatif dans tout src/lib. Chargé via `--import` (voir
// package.json::scripts.test:unit), jamais exécuté en prod.
// =============================================================================

import { registerHooks } from 'node:module';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const SRC_DIR = new URL('../src/', import.meta.url);

function firstExistingCandidate(specifier) {
  const rel = specifier.slice(2); // strip "@/"
  const base = new URL(rel, SRC_DIR).href;
  const candidates = [base, `${base}.ts`, `${base}/index.ts`];

  for (const candidate of candidates) {
    if (existsSync(fileURLToPath(candidate))) {
      return candidate;
    }
  }
  return null;
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('@/')) {
      const resolved = firstExistingCandidate(specifier);
      if (resolved) {
        return nextResolve(resolved, context);
      }
    }
    return nextResolve(specifier, context);
  },
});
