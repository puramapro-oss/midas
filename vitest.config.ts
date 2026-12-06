import { defineConfig } from 'vitest/config'
import { fileURLToPath } from 'node:url'

export default defineConfig({
  test: {
    environment: 'jsdom',
    globals: true,
    // *.test.ts est le format node:test (couvert par `npm run test:unit`) —
    // seuls les *.test.tsx (composants React, besoin de jsdom) sont vitest.
    include: ['src/**/*.test.tsx'],
    exclude: ['node_modules', '.next', 'mobile/**'],
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
})
