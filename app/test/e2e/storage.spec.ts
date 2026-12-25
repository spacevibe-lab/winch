// The Storage page of the built app on a synthetic home (LB7): what it lists, that nothing moves until it is ticked, that
// the move and its Undo reach the disk, and that what is in use stays. The Trash is the test's own folder.
import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { editProcesses, editStatus } from '../activity-home'
import { makeFixtureHome, type FixtureHome } from '../fixture'
import { launchApp } from '../launch'
import { addStorage, freeStorage, interruptMove, OLD_CLAUDE_LOG, trashed } from '../storage-home'

let home: FixtureHome
let app: ElectronApplication
let page: Page

const metric = (name: RegExp) => page.getByRole('group', { name: 'Summary' }).getByRole('button', { name })
const tick = (name: string) => page.getByRole('checkbox', { name, exact: true })
const age = (agent: string, days: number) => page.getByRole('button', { name: new RegExp(`^${agent} logs older than ${days} days`) })
const moveButton = () => page.getByRole('button', { name: /^Move .*to Trash$/ })
const toast = (text: string | RegExp) => page.locator('[data-sonner-toast]').filter({ hasText: text })
const goTo = (label: string) => page.locator('[data-slot="sidebar-menu-button"]').filter({ has: page.getByText(label, { exact: true }) }).click()

async function open() {
  app = await launchApp(home.env)
  page = await app.firstWindow()
  await page.setViewportSize({ width: 1280, height: 1024 })
  await goTo('Storage')
  await expect(page.locator('main h1')).toHaveText('Storage')
}

test.beforeEach(() => {
  home = makeFixtureHome()
})
test.afterEach(async () => {
  await app.close()
  home.remove()
})

test('lists old logs by age and the caches, with nothing ticked', async () => {
  freeStorage(home)
  await open()
  await expect(moveButton()).toBeDisabled()
  for (const box of await page.getByRole('checkbox').all()) await expect(box).not.toBeChecked()
  await expect(page.getByRole('checkbox')).toHaveCount(6)
  await expect(age('Claude Code', 180)).toBeVisible()
  await expect(age('Codex', 180)).toHaveCount(0)
  await expect(page.getByText('~/.claude/projects')).toBeVisible()
  await metric(/^Session logs/).click()
  await expect(page.getByRole('region', { name: 'Caches' })).toHaveCount(0)
  await metric(/^Caches/).click()
  await expect(page.getByRole('region', { name: 'Session logs' })).toHaveCount(0)
  await expect(metric(/^In use/)).toBeDisabled()
})

test('moves what is ticked to the Trash, and Undo brings it back byte for byte', async () => {
  freeStorage(home)
  await open()
  const log = join(home.dir, OLD_CLAUDE_LOG)
  const before = readFileSync(log, 'utf8')
  await tick('Session logs of Claude Code').click()
  await expect(age('Claude Code', 90)).toHaveAttribute('aria-pressed', 'true')
  await page.getByText('Debug logs').click() // the row ticks too
  await expect(tick('Debug logs of Claude Code')).toBeChecked()
  await expect(moveButton()).toHaveText(/^Move 4 MB to Trash$/)
  expect(trashed(home)).toEqual([])
  await moveButton().click()
  await expect(toast(/^Moved 3 files to the Trash: Claude Code logs, Claude Code caches/)).toBeVisible()
  expect(existsSync(log)).toBe(false)
  expect(trashed(home)).toHaveLength(3)
  await expect(page.getByText('Debug logs')).toHaveCount(0)
  await expect(age('Claude Code', 90)).toHaveCount(0)
  await expect(age('Claude Code', 30)).toBeVisible()
  await expect(moveButton()).toBeDisabled()

  await toast(/^Moved/).getByRole('button', { name: 'Undo' }).click()
  await expect(toast(/^Undone/)).toBeVisible()
  expect(readFileSync(log, 'utf8')).toBe(before)
  await expect(page.getByText('Debug logs')).toBeVisible()
  await expect(tick('Debug logs of Claude Code')).not.toBeChecked()
})

test('locks what an open agent uses and says why', async () => {
  addStorage(home)
  await open()
  await expect(page.getByRole('checkbox')).toHaveCount(0)
  await expect(moveButton()).toBeDisabled()
  await expect(page.getByRole('region', { name: 'Session logs' })).toContainText(/Claude Code has \d+ running sessions?, so its logs stay until/)
  await expect(page.getByRole('group', { name: 'In use', exact: true })).toContainText(/Claude Code has \d+ open sessions, so its caches are in use\./)
  await page.getByRole('button', { name: 'Show Sessions' }).click()
  await expect(page.locator('main h1')).toHaveText('Activity')
})

test('leaves the logs of a session that started after the scan, and says so', async () => {
  addStorage(home)
  editProcesses(home, (list) => (list.threads = []))
  for (const pid of [41001, 41002, 41003]) editStatus(home, pid, { status: 'idle' })
  await open()
  await tick('Session logs of Claude Code').click()
  await tick('App and plugin catalogs of Codex').click()
  editStatus(home, 41001, { status: 'shell' })
  await moveButton().click()
  await expect(toast(/^Moved 1 file to the Trash: Codex caches/)).toContainText('2 logs of Claude Code not moved. Claude Code has 1 running session, so its logs stay until it ends.')
  expect(existsSync(join(home.dir, OLD_CLAUDE_LOG))).toBe(true)
  await expect(page.getByRole('region', { name: 'Session logs' }).getByRole('img', { name: /^Locked/ })).toHaveCount(1)
})

test('says why when nothing may move, and keeps the ticks', async () => {
  freeStorage(home)
  await open()
  await tick('Session logs of Codex').click()
  writeFileSync(join(home.dir, '.spacevibe', 'usage-archive.json'), '{broken')
  await moveButton().click()
  await expect(page.locator('[data-sonner-toast][data-type="error"]')).toBeVisible()
  expect(trashed(home)).toEqual([])
  await expect(tick('Session logs of Codex')).toBeEnabled() // the write and the scan after it have ended
  await expect(tick('Session logs of Codex')).toBeChecked()
})

test('moves only the ticks that show', async () => {
  freeStorage(home)
  await open()
  await tick('Debug logs of Claude Code').click()
  await metric(/^Session logs/).click()
  await expect(moveButton()).toBeDisabled()
  await tick('Session logs of Codex').click()
  await moveButton().click()
  await expect(toast(/^Moved 1 file to the Trash: Codex logs/)).toBeVisible()
  expect(existsSync(join(home.dir, '.claude', 'debug', 'old.txt'))).toBe(true)
  await metric(/^Can be moved/).click()
  await expect(tick('Debug logs of Claude Code')).toBeChecked()
})

test('names a folder it could not read instead of showing it as empty', async () => {
  freeStorage(home)
  const closed = [join(home.dir, '.codex', 'sessions'), join(home.dir, '.claude', 'debug')]
  for (const dir of closed) chmodSync(dir, 0)
  await open()
  await expect(page.getByRole('region', { name: 'Session logs' })).toContainText('This folder could not be counted')
  await expect(page.getByRole('list', { name: 'Could not be read' })).toContainText('~/.claude/debug could not be read')
  await expect(metric(/^Can be moved/)).toHaveAccessibleName(/not all is counted/)
  for (const dir of closed) chmodSync(dir, 0o755) // so that the home can be removed
})

test('names the files of a move that was cut short, and puts them back', async () => {
  const staging = interruptMove(home)
  const log = join(home.dir, OLD_CLAUDE_LOG)
  await open()
  const notice = page.getByRole('region', { name: 'Interrupted move' })
  await expect(notice).toContainText('1 file is held in ~/.spacevibe/clean/')
  await tick('Session logs of Codex').click()
  await expect(moveButton()).toBeDisabled()
  expect(existsSync(log)).toBe(false) // the page only reads until it is asked
  await notice.getByRole('button', { name: 'Put Files Back' }).click()
  await expect(toast('Put back 1 file')).toBeVisible()
  await expect(notice).toHaveCount(0)
  expect(existsSync(log)).toBe(true)
  expect(existsSync(staging)).toBe(false)
  expect(trashed(home)).toEqual([])
  await expect(moveButton()).toBeEnabled()
})
