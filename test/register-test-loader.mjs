// =============================================================================
// MIDAS — Test loader bootstrap
// Enregistre le hook de résolution `@/` pour que `node --test` (test:unit)
// résolve les mêmes alias que tsconfig/webpack/vite, sans dupliquer les
// imports en relatif dans tout src/lib. Chargé via `--import` (voir
// package.json::scripts.test:unit), jamais exécuté en prod.
//
// Résout aussi explicitement l'extension `.ts` sur les specifiers relatifs
// sans extension (ex. `./pre-trade-simulation`, tel qu'écrit dans le code
// source) : le fallback natif de `--experimental-strip-types` qui essaie
// `.ts` automatiquement ne s'applique qu'à la chaîne de résolution par
// défaut, pas quand node:test's module-mock loader s'intercale dans la
// chaîne de hooks — sans ce cas explicite, mocker un module importé en
// relatif-sans-extension casse la résolution du VRAI import une fois le
// mock actif ailleurs dans la même chaîne.
// =============================================================================

import { registerHooks } from 'node:module';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const SRC_DIR = new URL('../src/', import.meta.url);

function firstExistingCandidate(baseUrl) {
  const candidates = [baseUrl, `${baseUrl}.ts`, `${baseUrl}/index.ts`];
  for (const candidate of candidates) {
    if (existsSync(fileURLToPath(candidate))) {
      return candidate;
    }
  }
  return null;
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    // Shared test-only adapter delivered by T5 in register-market-tests.mjs.
    // Node ESM needs the extension; keep the production Next imports unchanged.
    if (specifier === 'next/server' || specifier === 'next/headers') {
      return nextResolve(`${specifier}.js`, context);
    }

    // Strip query parameters for file resolution, but preserve them in the final URL
    const queryIndex = specifier.indexOf('?');
    const bareSpecifier = queryIndex === -1 ? specifier : specifier.slice(0, queryIndex);
    const queryString = queryIndex === -1 ? '' : specifier.slice(queryIndex);

    if (bareSpecifier.startsWith('@/')) {
      const resolved = firstExistingCandidate(new URL(bareSpecifier.slice(2), SRC_DIR).href);
      if (resolved) {
        return nextResolve(resolved + queryString, context);
      }
    }

    // Only repair extensionless application imports. Rewriting a dependency's
    // CommonJS require('./file.js') to a file: URL breaks Node 24 resolution.
    if ((bareSpecifier.startsWith('./') || bareSpecifier.startsWith('../'))
      && context.parentURL?.startsWith(SRC_DIR.href)
      && !/\.[a-z0-9]+$/i.test(bareSpecifier)) {
      const resolved = firstExistingCandidate(new URL(bareSpecifier, context.parentURL).href);
      if (resolved) {
        return nextResolve(resolved + queryString, context);
      }
    }

    return nextResolve(specifier, context);
  },
});
