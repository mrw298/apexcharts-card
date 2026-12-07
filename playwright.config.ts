import { defineConfig } from '@playwright/test';

// Characterisation tests run against the built card (npm run rollup) in the system Chrome.
export default defineConfig({
  testDir: 'test/browser',
  timeout: 30000,
  fullyParallel: true,
  reporter: [['list']],
  // Per-run output folder so parallel runs do not clean each other's results.
  outputDir: process.env.PW_OUT || 'test-results',
  use: {
    channel: 'chrome',
    headless: true,
    timezoneId: 'UTC',
    locale: 'en-GB',
    viewport: { width: 1000, height: 900 },
  },
});
