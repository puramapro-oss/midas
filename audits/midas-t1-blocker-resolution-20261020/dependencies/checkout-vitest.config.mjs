import { defineConfig } from 'vitest/config';
import ts from 'typescript';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

export default defineConfig({
  test: {
    environment: 'node',
    include: [
      'audits/midas-t1-blocker-resolution-20261020/dependencies/checkout-route.test.mjs',
      'audits/midas-t1-blocker-resolution-20261020/dependencies/pending-checkout/src/app/api/stripe/checkout/availability.test.tsx.txt',
    ],
  },
  plugins: [{
    name: 'exact-typescript-evidence',
    enforce: 'pre',
    resolveId(source, importer) {
      if (source.startsWith('.') && importer?.endsWith('.txt')) {
        for (const suffix of ['.ts.txt', '.tsx.txt']) {
          const candidate = fileURLToPath(new URL(source + suffix, pathToFileURL(importer)));
          if (existsSync(candidate)) return candidate;
        }
      }
    },
    async load(id) {
      if (/\.tsx?\.txt$/.test(id)) {
        return {
          code: ts.transpileModule(readFileSync(id, 'utf8'), {
            fileName: id.slice(0, -4),
            compilerOptions: {
              module: ts.ModuleKind.ESNext,
              target: ts.ScriptTarget.ES2022,
              jsx: ts.JsxEmit.ReactJSX,
            },
          }).outputText,
          map: null,
        };
      }
    },
  }],
  resolve: {
    alias: [
      {
        find: '@/lib/stripe/checkout-idempotency',
        replacement: fileURLToPath(new URL(
          './pending-checkout/src/lib/stripe/checkout-idempotency.ts.txt', import.meta.url,
        )),
      },
      { find: '@', replacement: fileURLToPath(new URL('../../../src', import.meta.url)) },
    ],
  },
});
