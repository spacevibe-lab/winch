import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'test/e2e',
  globalSetup: './test/install-electron.ts',
  timeout: 60_000,
  // Every test starts its own app on its own synthetic home, so they can run side by side.
  fullyParallel: true,
  workers: 4,
  reporter: [['list']],
})
