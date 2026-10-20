import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['audits/midas-t1-postdeploy-blockers-20261020/history-recovery.test.ts'],
    maxWorkers: 1,
  },
  resolve: { alias: { '@': fileURLToPath(new URL('../../src', import.meta.url)) } },
});
