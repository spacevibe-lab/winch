// Run by scripts/dev-fixture.sh --shots <dir>: the environment already points at a synthetic home (WINCH_FIXTURE_HOME).
import { expect, test } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { ALL_PAGES } from '../../src/renderer/src/pages'
import { launchApp } from '../launch'

test('one shot per page', async () => {
  const dir = process.env.WINCH_SHOT_DIR
  if (!dir || !process.env.WINCH_FIXTURE_HOME) throw new Error('Run through scripts/dev-fixture.sh --shots <dir>.')
  const picked = (process.env.SPACEVIBE_SHOT_SCREEN ?? '').split(',').map((s) => s.trim()).filter(Boolean)
  const pages = picked.length ? ALL_PAGES.filter((p) => picked.includes(p.key)) : ALL_PAGES
  if (picked.length && pages.length !== picked.length) throw new Error(`Unknown page in SPACEVIBE_SHOT_SCREEN: ${picked.join(',')}`)
  mkdirSync(dir, { recursive: true })

  const app = await launchApp(process.env)
  try {
    const page = await app.firstWindow()
    await page.setViewportSize({ width: 1440, height: 900 })
    await expect(page.locator('main[data-core]')).toHaveAttribute('data-core', 'ready', { timeout: 20_000 })
    const nav = page.locator('[data-slot="sidebar-menu-button"]')
    for (const p of pages) {
      await nav.filter({ has: page.getByText(p.label, { exact: true }) }).click()
      await expect(page.locator('[data-slot="page-title"]')).toHaveText(p.label)
      await page.screenshot({ path: join(dir, `${p.key}.png`) })
    }
  } finally {
    await app.close()
  }
})
