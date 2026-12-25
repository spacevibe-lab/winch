// The Agents page of the built app on a synthetic home (LB7): its figures are those of the pages they open.
import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { addProgram, makeFixtureHome, type FixtureHome } from '../fixture'
import { launchApp } from '../launch'

let home: FixtureHome
let app: ElectronApplication
let page: Page

const figure = (name: RegExp) => page.getByRole('button', { name })
const goTo = (label: string) => page.locator('[data-slot="sidebar-menu-button"]').filter({ has: page.getByText(label, { exact: true }) }).click()

async function open() {
  app = await launchApp(home.env)
  page = await app.firstWindow()
  await page.setViewportSize({ width: 1280, height: 1024 })
  await goTo('Agents')
  await expect(page.locator('main h1')).toHaveText('Agents')
}

test.beforeEach(() => {
  home = makeFixtureHome()
})
test.afterEach(async () => {
  await app.close()
  home.remove()
})

test('counts what each agent has, and a figure opens the page that lists it', async () => {
  await open()
  await expect(page.getByText('2 agent programs found on this Mac', { exact: true })).toBeVisible()
  for (const name of ['Claude Code: 11 skills', 'Claude Code: 6 subagents', 'Claude Code: 8 hooks', 'Codex: 4 skills', 'Codex: 1 subagent', 'Codex: 1 hook', 'Claude Code: 146 sessions in its logs', 'Codex: 34 sessions in its logs']) {
    await expect(page.getByRole('button', { name, exact: true })).toBeVisible()
  }
  await figure(/^Claude Code: \d+ hooks$/).click()
  await expect(page.locator('main h1')).toHaveText('Hooks')
  await goTo('Agents')
  await figure(/^Codex: \d+ skills?$/).click()
  await expect(page.locator('main h1')).toContainText(/skill/i)
})

test('says when an agent is not on this Mac', async () => {
  rmSync(join(home.dir, '.codex'), { recursive: true })
  rmSync(join(home.dir, '.local', 'bin', 'codex'))
  await open()
  await expect(page.getByText('1 agent program found on this Mac', { exact: true })).toBeVisible()
  await expect(page.getByRole('group', { name: 'Not found' })).toContainText('Codex')
  await expect(figure(/^Codex:/)).toHaveCount(0)
  await expect(page.getByRole('group', { name: 'Not found' }).getByRole('listitem')).toHaveCount(9)
  // With one agent on the Mac, every row of a page is that agent's.
  for (const [what, title] of [['hooks', 'Hooks'], ['skills', /skill/i], ['subagents', /subagent/i]] as const) {
    await goTo('Agents')
    const button = figure(new RegExp(`^Claude Code: \\d+ ${what}$`))
    const count = Number((await button.getAttribute('aria-label'))!.match(/\d+/)![0])
    await button.click()
    await expect(page.locator('main h1')).toHaveText(title)
    await expect(page.getByRole('option')).toHaveCount(count)
  }
})

test('does not take a folder that was left behind for an agent', async () => {
  rmSync(join(home.dir, '.local', 'bin', 'codex'))
  mkdirSync(join(home.dir, '.qwen'))
  addProgram(home.dir, 'opencode')
  addProgram(home.dir, 'goose')
  await open()
  await expect(page.getByText('2 agent programs found on this Mac')).toBeVisible()
  await expect(page.getByRole('group', { name: 'On this Mac', exact: true })).not.toContainText('Codex')
  await expect(page.getByRole('group', { name: 'On this Mac, not read yet' })).toContainText('OpenCode')
  await expect(page.getByRole('group', { name: 'Only a command found' })).toContainText('Goose')
  const folders = page.getByRole('group', { name: 'Only a folder found' })
  await expect(folders).toContainText('Qwen Code')
  await expect(folders).toContainText('~/.qwen')
  // What is in the folder is still listed on the other pages, so its figures stay.
  await expect(folders.getByRole('button', { name: 'Codex: 4 skills', exact: true })).toBeVisible()
})
