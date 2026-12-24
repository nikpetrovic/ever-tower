import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'tests/e2e',
  // Uses the installed Chrome, so there is no separate browser to download.
  fullyParallel: true,
  use: { channel: 'chrome', viewport: { width: 1440, height: 900 } },
})
