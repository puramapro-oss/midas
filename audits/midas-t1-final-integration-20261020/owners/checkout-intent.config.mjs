import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';
export default defineConfig({
  test: { environment: 'jsdom', include: ['audits/midas-t1-final-integration-20261020/owners/checkout-intent.test.tsx'] },
  resolve: { alias: { '@': fileURLToPath(new URL('../../../src', import.meta.url)) } },
});
