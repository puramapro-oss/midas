import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';
export default defineConfig({
  test: { environment: 'node', include: ['audits/midas-t1-coordinated-deploy-20261020/*.test.ts'] },
  resolve: { alias: { '@': fileURLToPath(new URL('../../src', import.meta.url)) } },
});
