// The Activity page of the built app on a synthetic home (LB7): what it lists, that it follows the core's reports, and that
// Stop asks first and reports what the core answered. The process list is the fixture's, so no real process is signalled.
import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { cpSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { addOddActivity, editProcesses, editStatus, makeStoppable, noSessions } from '../activity-home'
import { makeFixtureHome, type FixtureHome } from '../fixture'
import { launchApp } from '../launch'

let home: FixtureHome
let app: ElectronApplication
let page: Page

const RUNNING = 'Fix leaderboard rank tie'
const row = (text: string) => page.getByRole('option').filter({ hasText: text })
const group = (name: string) => page.getByRole('group', { name, exact: true })
const metric = (name: string | RegExp) => page.getByRole('group', { name: 'Summary' }).getByRole('button', { name, exact: typeof name === 'string' })
const panel = (name: string) => page.getByRole('complementary', { name, exact: true })
const dialog = () => page.getByRole('alertdialog')
const toast = (text: string) => page.locator('[data-sonner-toast]').filter({ hasText: text })
const goTo = (label: string) => page.locator('[data-slot="sidebar-menu-button"]').filter({ has: page.getByText(label, { exact: true }) }).click()

async function open() {
  app = await launchApp(home.env)
  page = await app.firstWindow()
  await page.setViewportSize({ width: 1280, height: 1024 })
  await goTo('Activity')
  await expect(page.locator('main h1')).toHaveText('Activity')
}

test.beforeEach(() => {
  home = makeFixtureHome()
})
test.afterEach(async () => {
  await app.close()
  home.remove()
})

test('lists the open sessions by what they need, with filters and a panel', async () => {
  await open()
  await expect(page.getByText('About $9.86 so far in 5 of 6 sessions, at API rates')).toBeVisible()
  await expect(metric('Open sessions: 6')).toHaveAttribute('aria-pressed', 'true')
  await expect(metric(/^Waiting for you: 1/)).toBeVisible()
  await expect(group('Waiting for you').getByRole('option')).toHaveCount(1)
  await expect(group('Running').getByRole('option')).toHaveCount(2)
  await expect(group('Idle').getByRole('option')).toHaveCount(1)
  await expect(group('Unmeasurable').getByRole('option')).toHaveCount(2)
  await expect(row(RUNNING)).toContainText('pnpm test')
  await expect(row(RUNNING)).toContainText('$0.89')
  await expect(row('New session')).toContainText('No project yet')

  await metric(/^Idle/).click()
  await expect(page.getByRole('option')).toHaveCount(1)
  await page.getByRole('textbox', { name: 'Filter sessions' }).fill('zzz')
  await expect(page.getByText('No session matches this filter.')).toBeVisible()
  await page.getByRole('button', { name: 'Clear Filters' }).click()
  await page.getByRole('button', { name: 'Project', exact: true }).click()
  await page.getByRole('menuitem', { name: /^spacevibe-bench/ }).click()
  await expect(page.getByRole('option')).toHaveCount(2)
  await page.getByRole('button', { name: 'spacevibe-bench', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Any project' }).click()

  await page.getByRole('listbox', { name: 'Sessions' }).focus()
  await page.keyboard.press('ArrowDown')
  await expect(page.getByRole('complementary')).toContainText('Answer in the terminal. Winch only shows that it is waiting.')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('complementary')).toHaveCount(0)
})

test('follows a session as its state changes, with no click', async () => {
  await open()
  await expect(row(RUNNING)).toContainText('Running')
  editStatus(home, 41001, { status: 'idle' })
  await expect(group('Idle').getByRole('option')).toHaveCount(2, { timeout: 10_000 })
  await expect(metric('Running: 1')).toBeVisible()
  // The subscription ends with the page and starts again when it opens.
  await goTo('Hooks')
  await expect(page.locator('main h1')).toHaveText('Hooks')
  editStatus(home, 41001, { status: 'shell' })
  await goTo('Activity')
  await expect(metric('Running: 2')).toBeVisible()
})

test('stops a session only after it asked', async () => {
  makeStoppable(home)
  await open()
  await expect(row(RUNNING).getByRole('button')).toBeHidden()
  await row(RUNNING).hover()
  await row(RUNNING).getByRole('button', { name: `Stop ${RUNNING}…` }).click()
  await expect(dialog()).toContainText('This ends the Claude Code process with pid 41001.')
  await expect(dialog()).toContainText('You cannot undo this.')
  await dialog().getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog()).toHaveCount(0)
  await expect(metric('Open sessions: 6')).toBeVisible()

  await row(RUNNING).click()
  await panel(RUNNING).getByRole('button', { name: 'Stop…' }).click()
  await dialog().getByRole('button', { name: 'Stop', exact: true }).click()
  await expect(toast(`Stopped ${RUNNING}`)).toBeVisible()
  await expect(toast(`Stopped ${RUNNING}`).getByRole('button', { name: 'Undo' })).toHaveCount(0)
  await expect(metric('Open sessions: 5')).toBeVisible()
  await expect(row(RUNNING)).toHaveCount(0)
  await expect(page.getByRole('complementary')).toHaveCount(0)
})

test('says why nothing was stopped when the process cannot be verified', async () => {
  await open() // the fixture's status file holds no start time
  await row(RUNNING).click()
  await panel(RUNNING).getByRole('button', { name: 'Stop…' }).click()
  await dialog().getByRole('button', { name: 'Stop', exact: true }).click()
  await expect(toast('That session could not be verified, so nothing was stopped.')).toBeVisible()
  await expect(metric('Open sessions: 6')).toBeVisible()
})

test('lists the failures, and says of a hook only what the logs hold', async () => {
  await open()
  await page.getByRole('button', { name: 'Failures 5' }).click()
  await expect(metric('All failures: 5')).toBeVisible()
  await expect(metric('Hooks: 2, Claude Code only')).toBeVisible()
  await expect(group('Still failing').getByRole('option')).toHaveCount(2)
  await expect(group('Hooks').getByRole('option')).toHaveCount(2)
  await expect(group('Passed since').getByRole('option')).toHaveText([/pnpm tsc --noEmit/])
  // Named as on the Hooks page, once the hooks have been read.
  await expect(row('block-env-edit.sh')).toBeVisible()
  await expect(page.locator('main')).not.toContainText(home.dir)

  await row('curl -s localhost:3000/health').click()
  await expect(page.getByRole('complementary')).toContainText('Exit code 7')
  await expect(page.getByRole('complementary')).toContainText('No later run passed in the logs')
  await metric(/^Passed since/).click()
  await expect(page.getByRole('option')).toHaveCount(1)
  await page.getByRole('button', { name: 'Sessions 6' }).click()
  await expect(metric('Open sessions: 6')).toHaveAttribute('aria-pressed', 'true')
})

test('copies the whole command, and says when it left a password out', async () => {
  addOddActivity(home)
  await open()
  // The machine's clipboard stays the person's own: the copy event is sent by hand and its text kept.
  await page.evaluate(() => {
    document.execCommand = () => {
      const clipboardData = new DataTransfer()
      document.dispatchEvent(new ClipboardEvent('copy', { clipboardData }))
      ;(window as unknown as { copied: string }).copied = clipboardData.getData('text/plain')
      return true
    }
  })
  const copied = () => page.evaluate(() => (window as unknown as { copied: string }).copied)
  await page.getByRole('button', { name: 'Failures 6' }).click()
  await row('curl -H').click()
  await page.getByRole('button', { name: 'Copy Command' }).click()
  await expect(toast('Command copied without its password')).toBeVisible()
  expect(await copied()).toBe(`curl -H "Authorization: Bearer •••" https://api.example.test/v1/${'deployments/'.repeat(12)}`)
  await row('curl -s localhost').click()
  await page.getByRole('button', { name: 'Copy Command' }).click()
  await expect(toast('Command copied').filter({ hasNotText: 'without' })).toBeVisible()
  expect(await copied()).toContain('curl -s localhost:3000/health')
})

test('the real copy still works after the core has answered', async () => {
  await open()
  await page.getByRole('button', { name: 'Failures 5' }).click()
  await row('curl -s localhost').click()
  // Keeps the text off the clipboard, but leaves the copy command and its need for a click as they are.
  await page.evaluate(() => {
    const set = DataTransfer.prototype.setData
    DataTransfer.prototype.setData = function (type) { set.call(this, type, 'test') }
  })
  await page.getByRole('button', { name: 'Copy Command' }).click()
  await expect(toast('Command copied')).toBeVisible()
})

test('says so when nothing is open and nothing has failed', async () => {
  noSessions(home)
  rmSync(join(home.dir, '.claude', 'projects'), { recursive: true, force: true })
  rmSync(join(home.dir, '.codex', 'sessions'), { recursive: true, force: true })
  await open()
  await expect(page.getByText('No session is open.', { exact: false })).toBeVisible()
  await page.getByRole('button', { name: 'Failures 0' }).click()
  await expect(page.getByText('No failed commands in the logs', { exact: false })).toBeVisible()
})

test('a double click does not answer the question it opens', async () => {
  makeStoppable(home)
  await open()
  await page.setViewportSize({ width: 960, height: 1100 }) // here the dialog's Stop lies over the panel's Stop…
  await row(RUNNING).click()
  await panel(RUNNING).getByRole('button', { name: 'Stop…' }).dblclick({ delay: 20 })
  await expect(dialog()).toBeVisible()
  await expect(page.locator('[data-sonner-toast]')).toHaveCount(0)
})

test('offers no Stop where two processes have one session', async () => {
  makeStoppable(home)
  cpSync(join(home.dir, '.claude/sessions/41001.json'), join(home.dir, '.claude/sessions/41999.json'))
  editStatus(home, 41999, { pid: 41999 })
  editProcesses(home, (list) => {
    list.alive.push(41999)
    list.starts![41999] = list.starts![41001]
  })
  await open()
  await expect(row(RUNNING)).toHaveCount(2)
  await row(RUNNING).last().click()
  await expect(page.getByRole('complementary')).toContainText('this session is open in more than one process')
  await expect(page.getByRole('button', { name: /^Stop/ })).toHaveCount(0)
})

test('the core stops reading once the page is left, also in the middle of a Stop', async () => {
  makeStoppable(home)
  await open()
  await row(RUNNING).click()
  await panel(RUNNING).getByRole('button', { name: 'Stop…' }).click()
  await dialog().getByRole('button', { name: 'Stop', exact: true }).click()
  await goTo('Hooks')
  await expect(toast(`Stopped ${RUNNING}`)).toBeVisible()
  await page.waitForTimeout(1000)
  const reports = await page.evaluate(
    () =>
      new Promise<number>((done) => {
        let n = 0
        window.winch.on('activity/report', () => n++)
        setTimeout(() => done(n), 7000)
      }),
  )
  expect(reports).toBe(0)
})
