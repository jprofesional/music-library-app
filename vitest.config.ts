import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    testTimeout: 20000,
    // `npm run test:coverage` (BL-30): a report only, no minimum (ADR-14). The UI acceptance tests (e2e/) are not
    // counted.
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      reporter: ['text-summary', 'json-summary', 'html'],
    },
  },
});
