// The Limits page of the built app on a synthetic home (LM1): the core's own reading of Claude Code's cache and a Codex log.
import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { makeFixtureHome, type FixtureHome } from '../fixture'
import { launchApp } from '../launch'
import { writeEdgeLimits, writeTypicalLimits } from '../limits-home'

let home: FixtureHome
let app: ElectronApplication
let page: Page

const metric = (name: string | RegExp) => page.getByRole('group', { name: 'Summary' }).getByRole('button', { name })
const agent = (name: string) => page.getByRole('region', { name, exact: true })
const windows = () => page.locator('li[data-window]')

async function open(ready = 'Limits') {
  app = await launchApp(home.env)
  page = await app.firstWindow()
  await page.setViewportSize({ width: 1280, height: 1024 })
  await page.locator('[data-slot="sidebar-menu-button"]').filter({ has: page.getByText('Limits', { exact: true }) }).click()
  await expect(page.locator('main h1')).toHaveText(ready)
}

test.beforeEach(() => {
  home = makeFixtureHome()
})
test.afterEach(async () => {
  await app.close()
  home.remove()
})

test('shows the share left of every window, and filters by agent and by pace', async () => {
  writeTypicalLimits(home)
  await open()
  await expect(metric('All windows: 5, 2 agents')).toHaveAttribute('aria-pressed', 'true')
  await expect(metric('Claude Code: 12%, left, weekly Opus')).toBeVisible()
  await expect(metric('Codex: 71%, left, weekly')).toBeVisible()
  await expect(agent('Claude Code')).toContainText('Read 12m ago')
  await expect(agent('Codex')).toContainText('Plus')
  await expect(page.getByRole('meter', { name: 'Weekly, Opus' })).toHaveAttribute('aria-valuetext', '12% left, 25% of the time to go')
  await expect(page.getByRole('region', { name: 'Next resets' })).toContainText('Weekly')

  await metric(/^Faster than time/).click()
  await expect(windows()).toHaveCount(1)
  await metric(/^Codex/).click()
  await expect(windows()).toHaveCount(2)
  await expect(agent('Claude Code')).toHaveCount(0)
  await metric(/^All windows/).click()
  await expect(windows()).toHaveCount(5)
})

test('guesses nothing past a reset, counts down the last hour and marks an old reading', async () => {
  writeEdgeLimits(home)
  await open()
  await expect(windows().nth(0)).toContainText('Passed')
  await expect(windows().nth(1)).toContainText('4%')
  await expect(windows().nth(2)).toContainText('Over')
  const clock = windows().nth(1).getByText(/^\d\d:\d\d$/)
  const before = await clock.textContent()
  await expect(clock).not.toHaveText(before!)
  await expect(agent('Codex')).toContainText('Read 9h ago')
  await expect(agent('Codex').locator('[data-slot="time-left"]')).toHaveCount(0)
})

test('says when an agent has recorded nothing, and when there is no agent', async () => {
  await open()
  await expect(agent('Claude Code')).toContainText('No reading yet. Open /usage in Claude Code to record one.')
  await expect(metric(/^Claude Code: not known/)).toBeDisabled()
  await app.close()
  rmSync(join(home.dir, '.claude'), { recursive: true })
  rmSync(join(home.dir, '.codex'), { recursive: true })
  await open('No limits yet')
})
