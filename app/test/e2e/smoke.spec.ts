// Launches the built app (out/) on a synthetic home with SPACEVIBE_TEST=1 and checks that the core answered, that
// the renderer has no Node access and that the bridge refuses a method outside the list (EL-R6, EL-A4).
import { expect, test } from '@playwright/test'
import { makeFixtureHome } from '../fixture'
import { launchApp } from '../launch'

test('the app starts its core on the fixture home', async () => {
  const home = makeFixtureHome()
  const app = await launchApp(home.env)
  try {
    const page = await app.firstWindow()
    await expect(page.locator('main[data-core]')).toHaveAttribute('data-core', 'ready', { timeout: 20_000 })
    const nav = page.locator('[data-slot="sidebar-menu-button"]')
    await expect(nav).toHaveCount(12)
    await expect(page.locator('[data-slot="sidebar-group-label"]')).toHaveText(['Control', 'Balance', 'Watch', 'Clean up', 'Setup'])
    // Group labels are 11px: `cn` must not drop the size beside the text colour.
    await expect(page.locator('[data-slot="sidebar-group-label"]').first()).toHaveCSS('font-size', '11px')

    // Every page shows in the sidebar without scrolling, from the smallest window up.
    for (const height of [600, 660, 740, 741, 800]) {
      await page.setViewportSize({ width: 960, height })
      await expect.poll(() => page.evaluate(() => innerHeight)).toBe(height)
      await expect.poll(() => page.locator('[data-slot="sidebar-content"]').evaluate((e) => e.scrollHeight - e.clientHeight), `hidden at ${height}`).toBeLessThanOrEqual(0)
    }

    const isolated = await page.evaluate(() => ({
      require: typeof (globalThis as Record<string, unknown>).require,
      process: typeof (globalThis as Record<string, unknown>).process,
    }))
    expect(isolated).toEqual({ require: 'undefined', process: 'undefined' })

    const refused = await page.evaluate(() =>
      (window.winch.call as (m: string) => Promise<unknown>)('initialize').then(
        () => 'accepted',
        (f: { code: number }) => f.code,
      ),
    )
    expect(refused).toBe(-32601)

    const rows = await page.evaluate(() => window.winch.call<{ items: unknown[] }>('loadout.rows').then((r) => r.items.length))
    expect(rows).toBeGreaterThan(0)

    await nav.filter({ hasText: 'Limits' }).click()
    await expect(page.locator('[data-slot="page-title"]')).toHaveText('Limits')
    await expect(nav.filter({ hasText: 'Limits' })).toHaveAttribute('aria-current', 'page')
  } finally {
    await app.close()
    home.remove()
  }
})

