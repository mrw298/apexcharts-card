import { defineConfig } from 'vitest/config';

// Unit-level characterisation tests for the library-independent code (data pipeline, config, utils).
export default defineConfig({
  test: {
    include: ['test/unit/**/*.test.ts'],
    environment: 'happy-dom',
    env: { TZ: 'UTC' },
  },
});
