// The Agents page of the built app on a synthetic home (LB7): its figures are those of the pages they open.
import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { chmodSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { addProgram, makeFixtureHome, type FixtureHome } from '../fixture'
import { launchApp } from '../launch'
import { freeStorage } from '../storage-home'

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

test('says when the logs of an agent cannot be read', async () => {
  const logs = join(home.dir, '.codex', 'sessions')
  chmodSync(logs, 0)
  try {
    await open()
    await expect(page.getByRole('button', { name: 'Codex: Not known: some files could not be read' })).toHaveText('?')
    await expect(page.getByRole('list', { name: 'Could not be read' })).toContainText('~/.codex/sessions could not be read')
    await expect(figure(/^Claude Code: 146 sessions in its logs$/)).toBeVisible()
  } finally {
    chmodSync(logs, 0o755)
  }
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

const shows = (agent: string) => page.getByRole('switch', { name: `Show ${agent} in Winch` })
const toast = (text: string) => page.locator('[data-sonner-toast]').filter({ hasText: text })
const PAGES = ['Inbox', 'Hooks', 'Rules', 'MCP servers', 'Skills', 'Subagents', 'Limits', 'Usage', 'Activity', 'Storage']
const offFile = () => join(home.dir, '.spacevibe', 'clis-off.json')

test('an agent that is turned off is on no other page, and Undo brings it back', async () => {
  test.slow() // it opens every page
  freeStorage(home)
  await open()
  await shows('Codex').click()
  await expect(toast('Turned off Codex')).toBeVisible()
  await expect(shows('Codex')).not.toBeChecked()
  await expect(shows('Codex')).toBeFocused()
  await expect(page.getByRole('group', { name: 'Codex', exact: true })).toContainText('hidden from every other page')
  expect(readFileSync(offFile(), 'utf8')).toBe('{"version":1,"off":["codex"]}\n')
  for (const name of PAGES) {
    await goTo(name)
    await expect(page.locator('main h1')).not.toHaveText(/^(Reading|Measuring)/)
    await expect(page.locator('main'), name).not.toContainText('Codex')
    await expect(page.locator('main').getByRole('img', { name: 'Codex' }), name).toHaveCount(0)
  }
  await goTo('Agents')
  await shows('Codex').click()
  await expect(shows('Codex')).toBeChecked()
  await shows('Codex').click()
  // The offer of the first switch can still be there, under the new one.
  await toast('Turned off Codex').and(page.locator('[data-front="true"]')).getByRole('button', { name: 'Undo' }).click()
  await expect(shows('Codex')).toBeChecked()
  await goTo('Skills')
  await expect(page.locator('main')).toContainText('Missing in Codex')
})

test('stays off after a restart, and says so where nothing is left to show', async () => {
  await open()
  await shows('Claude Code').click()
  await expect(shows('Claude Code')).not.toBeChecked()
  await goTo('Rules')
  await expect(page.locator('main')).toContainText('Claude Code, which is turned off')
  await expect(page.getByRole('button', { name: 'Add Rule' })).toHaveCount(0)
  await goTo('Hooks')
  await expect(page.getByRole('option')).toHaveCount(1)
  await app.close()
  await open()
  await expect(shows('Claude Code')).not.toBeChecked()
  await shows('Codex').click()
  await expect(shows('Codex')).not.toBeChecked()
  for (const name of PAGES) {
    await goTo(name)
    await expect(page.locator('main h1')).toHaveText('Every agent is turned off')
  }
  await page.getByRole('button', { name: 'Open Agents' }).click()
  await shows('Claude Code').click()
  await expect(figure(/^Claude Code: \d+ skills$/)).toBeVisible()
})

test('a broken list turns nothing off, is named and is left alone', async () => {
  mkdirSync(join(home.dir, '.spacevibe'), { recursive: true })
  writeFileSync(offFile(), '{broken')
  await open()
  await expect(shows('Codex')).toBeChecked()
  await expect(page.getByRole('list', { name: 'Could not be read' })).toContainText('every agent shows as on')
  await shows('Codex').click()
  await expect(toast('nothing was changed')).toBeVisible()
  await expect(shows('Codex')).toBeChecked()
  expect(readFileSync(offFile(), 'utf8')).toBe('{broken')
})
