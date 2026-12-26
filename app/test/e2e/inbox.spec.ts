// The Inbox of the built app on a synthetic home (LB7): it lists what the other pages know, a row opens its page, and every
// write reaches the disk and Undo takes it back.
import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { editProcesses, editStatus } from '../activity-home'
import { makeFixtureHome, type FixtureHome } from '../fixture'
import { addFindings, addRepeatedHooks, clearHome, REPEATED } from '../inbox-home'
import { launchApp } from '../launch'

let home: FixtureHome
let app: ElectronApplication
let page: Page

const row = (text: string) => page.getByRole('main').getByRole('listitem').filter({ hasText: text })
const metric = (name: string | RegExp) => page.getByRole('group', { name: 'Summary' }).getByRole('button', { name })
const button = (name: string | RegExp) => page.getByRole('button', { name, exact: true })
const goTo = (label: string) => page.locator('[data-slot="sidebar-menu-button"]').filter({ has: page.getByText(label, { exact: true }) }).click()
const kept = () => {
  const file = join(home.dir, '.spacevibe', 'kept-findings.json')
  return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')).kept as string[]) : []
}

async function open() {
  app = await launchApp(home.env)
  page = await app.firstWindow()
  await page.setViewportSize({ width: 1280, height: 1024 })
  await expect(page.locator('main h1')).toHaveText('Inbox')
  await expect(page.getByText(/^From your agents' files and logs/)).toBeVisible({ timeout: 20_000 })
}

test.beforeEach(() => {
  home = makeFixtureHome()
})
test.afterEach(async () => {
  await app.close()
  home.remove()
})

test('is the first page, and lists every finding by job', async () => {
  addFindings(home)
  await open()
  for (const name of ['All: 14', 'Control: 7, 2 scripts missing', 'Balance: 2, 9 missing', 'Watch: 2, 1 waiting', 'Clean up: 3, 120 MB']) await expect(metric(name)).toBeVisible()
  await expect(page.locator('[data-slot="sidebar-menu-badge"]')).toHaveText('14')
  await expect(page.getByRole('main').getByRole('listitem')).toHaveCount(14)
  await expect(row('Weekly limit')).toContainText('18% left, resets in 3d 2h')
  await expect(row('Old logs and caches').getByRole('img', { name: 'Codex' })).toBeVisible()

  await metric(/^Watch/).click()
  await expect(page.getByRole('main').getByRole('listitem')).toHaveCount(2)
})

test('a row opens the page it comes from, on that item', async () => {
  addFindings(home)
  await open()
  const goes: [string, string | RegExp, () => Promise<void>][] = [
    ['notify.sh', 'Hooks', () => expect(page.getByRole('complementary', { name: 'notify.sh' })).toBeVisible()],
    ['Read(*)', 'Rules', () => expect(page.getByRole('complementary', { name: 'Read(*)' })).toBeVisible()],
    ['Skills missing in Codex', 'Skills', () => expect(page.getByRole('option')).toHaveCount(5)],
    ['Subagents that never ran', 'Subagents', async () => { // with a plugin's, which no finding counts
      await expect(page.getByRole('option')).toHaveCount(2)
      await expect(page.getByRole('option').filter({ hasText: 'architect' })).toBeVisible()
    }],
    ['Waits for you', 'Activity', () => expect(page.getByRole('complementary')).toContainText('Waiting for you')],
    ['Weekly limit', 'Limits', () => expect(metric(/^Claude Code/)).toHaveAttribute('aria-pressed', 'true')],
    ['Old logs and caches', 'Storage', async () => {}],
  ]
  for (const [text, title, check] of goes) {
    await row(text).getByRole('button').first().click()
    await expect(page.locator('main h1')).toHaveText(title)
    await check()
    await goTo('Inbox')
  }
  // From the sidebar a page opens with nothing picked.
  await goTo('Hooks')
  await expect(page.getByRole('option').first()).toBeVisible()
  await expect(page.getByRole('complementary')).toHaveCount(0)
})

test('Keep takes a finding off the list for good, and Undo and Stop Keeping bring it back', async () => {
  await open()
  const all = await page.getByRole('main').getByRole('listitem').count()
  const gap = 'Skills missing in Codex'
  await row(gap).hover()
  await button(`Keep ${gap}`).dblclick() // the second click must not reach the row under it, which opens Skills
  await expect(row(gap)).toHaveCount(0)
  await expect(page.locator('main h1')).toHaveText('Inbox')
  await expect(page.locator('[data-slot="sidebar-menu-badge"]')).toHaveText(String(all - 1))
  expect(kept()).toHaveLength(1)
  await button('Undo').click()
  await expect(row(gap)).toBeVisible()
  expect(kept()).toHaveLength(0)

  await row('Waits for you').hover()
  await row('Waits for you').getByRole('button', { name: /^Keep / }).click()
  await expect(row('Waits for you')).toHaveCount(0)
  await row(gap).hover()
  await button(`Keep ${gap}`).click()
  await expect(button('Kept 2')).toBeVisible()

  await app.close()
  await open()
  await expect(page.getByRole('main').getByRole('listitem')).toHaveCount(all - 2)
  await button('Kept 2').click()
  await row(gap).hover()
  await button(`Stop Keeping ${gap}`).click()
  await expect(button('Kept 1')).toBeVisible()
  await button('Open').click()
  await expect(row(gap)).toBeVisible()
  await expect(row('Waits for you')).toHaveCount(0)
})

test('works from the keyboard: Keep, then the focus is on the next finding', async () => {
  await open()
  const rows = page.getByRole('main').getByRole('listitem')
  const [first, second] = [await rows.nth(0).getAttribute('data-finding'), await rows.nth(1).getAttribute('data-finding')]
  await rows.nth(0).getByRole('button').first().focus()
  await page.keyboard.press('Tab')
  await expect(rows.nth(0).getByRole('button', { name: /^Keep / })).toHaveCSS('opacity', '1')
  await page.keyboard.press('Enter')
  await expect(page.locator(`[data-finding="${first}"]`)).toHaveCount(0)
  await expect(page.locator(`[data-finding="${second}"] [data-open]`)).toBeFocused()
})

test('removes a hook whose script is missing, and Undo puts the file back byte for byte', async () => {
  await open()
  const file = join(home.dir, '.claude', 'settings.json')
  const before = readFileSync(file, 'utf8')
  await row('notify.sh').hover()
  await expect(row('notify.sh').locator('.lucide-chevron-right')).toHaveCSS('visibility', 'visible')
  await button('Remove notify.sh…').click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Remove' }).click()
  await expect(row('notify.sh')).toHaveCount(0)
  expect(readFileSync(file, 'utf8')).not.toContain('notify.sh')
  await button('Undo').click()
  await expect(row('notify.sh')).toBeVisible()
  expect(readFileSync(file, 'utf8')).toBe(before)
  // A failing hook may still be wanted, so only its page offers Remove.
  await row('prettier').hover()
  await expect(row('prettier').getByRole('button', { name: /^Remove/ })).toHaveCount(0)
})

test('shows the hooks that call one missing script as one row, which opens to each of them', async () => {
  addFindings(home)
  addRepeatedHooks(home)
  await open()
  // 12 hooks more than the 14 findings without them, and one row more.
  for (const name of ['All: 15', 'Control: 8, 3 scripts missing']) await expect(metric(name)).toBeVisible()
  await expect(page.locator('[data-slot="sidebar-menu-badge"]')).toHaveText('15')
  await expect(page.getByRole('main').getByRole('listitem')).toHaveCount(15)
  await expect(row(REPEATED)).toContainText('Called by 12 hooks, but its 3 files are missing')
  await expect(row(REPEATED)).toContainText('3 places')

  await button(REPEATED).press('Enter')
  await expect(button(REPEATED)).toHaveAttribute('aria-expanded', 'true')
  const hooks = page.getByRole('list', { name: `Hooks that call ${REPEATED}` }).getByRole('listitem')
  await expect(hooks).toHaveCount(12)
  await expect(metric('All: 15')).toBeVisible()
  await expect(hooks.filter({ hasText: '--pane 2' }).filter({ hasText: 'PreToolUse' })).toContainText('Bash')
  await expect(hooks.filter({ hasText: 'spacevibe-api' }).first().getByRole('button', { name: /^Remove/ })).toHaveCount(0)
  await hooks.filter({ hasText: '--pane 2' }).filter({ hasText: 'PreToolUse' }).getByRole('button').first().click()
  await expect(page.locator('main h1')).toHaveText('Hooks')
  await expect(page.getByRole('complementary', { name: REPEATED })).toContainText('--pane 2')
})

test('keeps a missing script with every hook that calls it, or one hook of it alone', async () => {
  addRepeatedHooks(home)
  await open()
  const all = await page.getByRole('main').getByRole('listitem').count()
  await button(REPEATED).click()
  const hooks = page.getByRole('list', { name: `Hooks that call ${REPEATED}` }).getByRole('listitem')
  await hooks.first().hover()
  await hooks.first().getByRole('button', { name: /^Keep / }).click()
  await expect(hooks).toHaveCount(11)
  await expect(row(REPEATED).first()).toContainText('Called by 11 hooks')
  await expect(button('Kept 1')).toBeVisible()
  await expect(metric(`All: ${all}`)).toBeVisible()

  await row(REPEATED).first().hover()
  await button(`Keep ${REPEATED}`).click()
  await expect(row(REPEATED)).toHaveCount(0)
  await expect(page.locator('[data-slot="sidebar-menu-badge"]')).toHaveText(String(all - 1))
  expect(kept()).toHaveLength(2)

  await expect(button('Kept 1')).toBeVisible()
  await button('Kept 1').click()
  await expect(row(REPEATED)).toContainText('Called by 12 hooks')
  await button(REPEATED).click()
  await expect(hooks).toHaveCount(12)
  await expect(hooks.getByRole('button', { name: /^Stop Keeping/ })).toHaveCount(0) // they come back together
  await button(`Stop Keeping ${REPEATED}`).click()
  await expect(hooks).toHaveCount(0)
  await expect(row(REPEATED)).toContainText('Called when a session starts') // kept by itself before, so still kept
  await expect(button('Kept 1')).toBeVisible()
  expect(kept()).toHaveLength(1)
  await button('Open').click()
  await expect(row(REPEATED).first()).toContainText('Called by 11 hooks')
})

test('removes every hook of a missing script that Winch may change, and Undo puts them back', async () => {
  addRepeatedHooks(home)
  await open()
  const file = join(home.dir, '.codex', 'hooks.json')
  const before = readFileSync(file, 'utf8')
  await row(REPEATED).hover()
  await button(`Remove ${REPEATED}…`).click()
  const dialog = page.getByRole('alertdialog')
  await expect(dialog).toContainText('Remove 8 hooks?')
  await expect(dialog).toContainText('4 more stay, in files Winch does not change.')
  await expect(dialog.getByRole('listitem').first()).toContainText('--pane 1')
  await dialog.getByRole('button', { name: 'Remove' }).click()
  await expect(row(REPEATED)).toContainText('Called by 4 hooks, but its 2 files are missing')
  await expect(row(REPEATED)).toContainText('2 projects')
  await expect(button(`Remove ${REPEATED}…`)).toHaveCount(0)
  expect(readFileSync(file, 'utf8')).not.toContain(REPEATED)
  await button('Undo').click()
  await expect(row(REPEATED)).toContainText('Called by 12 hooks')
  expect(readFileSync(file, 'utf8')).toBe(before)
})

for (const event of ['SessionStart', 'Stop']) test(`moves the focus to the hook that is left when an opened script of two loses the one on ${event}`, async () => {
  const file = join(home.dir, '.claude', 'settings.json')
  const config = JSON.parse(readFileSync(file, 'utf8'))
  const command = `sh '${join(home.dir, 'gone', 'pair.sh')}'`
  config.hooks.SessionStart.push({ hooks: [{ type: 'command', command }] })
  config.hooks.Stop.push({ hooks: [{ type: 'command', command }] })
  writeFileSync(file, JSON.stringify(config))
  await open()
  await button('pair.sh').press('Enter')
  await button(`Keep pair.sh on ${event}`).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('list', { name: 'Hooks that call pair.sh' })).toHaveCount(0)
  await expect(button('pair.sh')).toBeFocused()
})

test('says that nothing needs you only when everything was read', async () => {
  clearHome(home)
  await open()
  await expect(page.getByText('Nothing needs you.')).toBeVisible()
  await expect(metric('All: 0')).toBeVisible()
  await expect(page.locator('[data-slot="sidebar-menu-badge"]')).toHaveCount(0)
  await app.close()
  writeFileSync(join(home.dir, '.claude', 'settings.json'), '{broken')
  await open()
  await expect(page.getByText('Nothing found in what Winch could read.')).toBeVisible()
  await expect(metric('Control: not known')).toBeVisible()
  await expect(page.getByText('Nothing needs you.')).toHaveCount(0)
})

test('shows every finding when the Keep list cannot be read, and does not offer Keep', async () => {
  const file = join(home.dir, '.spacevibe', 'kept-findings.json')
  writeFileSync(file, '{broken')
  await open()
  await expect(page.getByText(/^What you kept could not be read/)).toBeVisible()
  await expect(page.getByRole('main').getByRole('listitem').first()).toBeVisible()
  await expect(page.getByRole('button', { name: /^Keep / })).toHaveCount(0)
  await button('Kept').click()
  await expect(page.getByText('What you kept is not known.')).toBeVisible()
  expect(readFileSync(file, 'utf8')).toBe('{broken')
})

test('measures logs and caches again when a move to the Trash is undone', async () => {
  addFindings(home)
  await open()
  await row('Old logs and caches').getByRole('button').first().click()
  await page.getByRole('checkbox', { name: /catalog|cache/i }).first().click()
  await page.getByRole('button', { name: /^Move/ }).click()
  await expect(button('Undo')).toBeVisible()
  await goTo('Inbox')
  await expect(page.getByText(/^From your agents' files and logs/)).toBeVisible()
  await expect(row('Old logs and caches')).toHaveCount(0)
  await button('Undo').click()
  await expect(row('Old logs and caches')).toBeVisible()
})

test('does not say 0 for a session that may be waiting, or once the files cannot be read again', async () => {
  clearHome(home)
  editStatus(home, 41002, { status: 'idle' })
  editProcesses(home, (list) => (list.alive = [41002]))
  await open()
  await expect(page.getByText('Nothing needs you.')).toBeVisible()
  // A state the core cannot place, as a permission prompt is.
  editStatus(home, 41002, { status: 'odd' })
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(metric('Watch: not known')).toBeVisible()
  await expect(page.getByText('Nothing needs you.')).toHaveCount(0)
  await expect(metric('Control: 0')).toBeVisible()
  await app.evaluate(({ ipcMain }) => ipcMain.removeHandler('core:call'))
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(metric('Control: not known')).toBeVisible()
})

test('follows a session that starts to wait while the page is open', async () => {
  editStatus(home, 41002, { status: 'idle' })
  await open()
  await expect(row('Waits for you')).toHaveCount(0)
  editStatus(home, 41002, { status: 'busy' })
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(row('Waits for you')).toHaveCount(1)
})
