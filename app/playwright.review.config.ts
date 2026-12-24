// Pictures, measurements and mock pairs for a UI review; run by scripts/ui-review.sh. Not part of the tests.
import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'test/ui-review',
  globalSetup: './test/install-electron.ts',
  timeout: 90_000,
  fullyParallel: true,
  workers: 4,
  reporter: [['list']],
  globalTeardown: './test/ui-review/report.ts',
  snapshotPathTemplate: '{testDir}/approved/{arg}{ext}',
})
