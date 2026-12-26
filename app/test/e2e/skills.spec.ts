// The Skills page of the built app on a synthetic home: what it shows, and that every write reaches the disk and Undo
// takes it back (EP-R3). WINCH_SHOT_DIR also writes a picture of each state.
import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fiveAgentsItems } from '../five-agents-items'
import { coreBinary, makeFixtureHome, type FixtureHome } from '../fixture'
import { launchApp } from '../launch'

let home: FixtureHome
let app: ElectronApplication
let page: Page

const NAME = { position: { x: 40, y: 20 } } // on the row's name: its middle can be a logo, which is a switch
const row = (name: string) => page.locator(`[role="option"][data-name="${name}"]`)
const metric = (label: string) => page.getByRole('group', { name: 'Summary' }).getByRole('button', { name: label })
const panel = (name: string) => page.getByRole('complementary', { name })
const toast = (text: string) => page.locator('[data-sonner-toast]').filter({ hasText: text })
const skillFile = (agent: 'claude' | 'codex', name: string) => join(home.dir, `.${agent}`, 'skills', name, 'SKILL.md')

async function shot(name: string) {
  const dir = process.env.WINCH_SHOT_DIR
  if (!dir) return
  mkdirSync(dir, { recursive: true })
  await page.waitForTimeout(250) // let open and close animations finish
  await page.screenshot({ path: join(dir, `${name}.png`) })
}

// The app opens on the Inbox.
const goToSkills = () => page.locator('[data-slot="sidebar-menu-button"]').filter({ has: page.getByText('Skills', { exact: true }) }).click()

// The open tooltip only: when rows move under the pointer, one that is fading out can say the same.
const hint = () => page.locator('[data-slot="tooltip-content"][data-open]')

async function open(core?: string) {
  app = await launchApp(home.env, { core })
  page = await app.firstWindow()
  await page.setViewportSize({ width: 1280, height: 1024 })
  await goToSkills()
}

test.beforeEach(() => {
  home = makeFixtureHome()
})

test.afterEach(async () => {
  await app.close()
  home.remove()
})

test('does not call a skill never ran while a log could not be read, and keeps the use of a deleted log', async () => {
  const log = join(home.dir, '.claude/projects/-tmp-old/old.jsonl')
  mkdirSync(join(log, '..'), { recursive: true })
  writeFileSync(log, '{"type":"assistant","timestamp":"2026-10-01T10:00:00Z","message":{"content":[{"type":"tool_use","name":"Skill","input":{"skill":"review-change"}}]}}\n')
  await open()
  await expect(row('review-change')).not.toContainText('Never ran')
  await expect(metric('Never ran: 2')).toBeVisible()
  await app.close()

  rmSync(log)
  await open()
  await expect(metric('Never ran: 2')).toBeVisible()
  await app.close()

  // Compressed by name, but not readable as such.
  for (const file of ['.claude/projects/-tmp-old/broken.jsonl.zst', '.codex/sessions/broken.jsonl.zst']) writeFileSync(join(home.dir, file), 'not a log')
  await open()
  await expect(metric('Never ran: not known')).toBeVisible()
  await expect(page.getByText('could not be read, so new use in it is not counted').first()).toBeVisible()
})

test('lists, filters and sorts the skills of both agents', async () => {
  await open()
  await expect(page.locator('main h1')).toHaveText('Skills')
  await expect(page.getByRole('group', { name: 'Summary' }).getByRole('button')).toHaveCount(4) // none for Claude Code, which lacks nothing
  await expect(metric('All skills: 11, 9 global')).toHaveAttribute('aria-pressed', 'true')
  await expect(metric('Missing in Codex: 5, can be added')).toBeVisible()
  await expect(page.getByText(/^Usage from logs since .+ sessions scanned$/)).toBeVisible()
  await expect(page.getByText('Logs scanned just now')).toBeVisible()
  await expect(row('review-change')).toContainText('Never ran')
  await expect(row('skill-creator')).toContainText('Added recently')
  await shot('list')

  await page.getByRole('button', { name: 'Never ran: 3' }).click()
  await expect(page.getByRole('option')).toHaveCount(3)
  await expect(row('review-change')).toBeVisible()
  await expect(row('tdd')).toHaveCount(0)
  await page.getByRole('textbox', { name: 'Filter skills' }).fill('zzz')
  await expect(page.getByText('No skill matches this filter.')).toBeVisible()
  await shot('no-match')
  await page.getByRole('button', { name: 'Clear Filters' }).click()

  await metric('Missing in Codex').click()
  await expect(page.getByRole('option')).toHaveCount(5) // the plugin's skill is in the group of what cannot be changed
  await expect(row('tdd')).toBeVisible()
  await expect(row('explain')).toHaveCount(0)
  await shot('missing')
  await metric('All skills').click()
  await expect(row('explain')).toBeVisible()

  await page.getByRole('button', { name: 'Where' }).click()
  await shot('where-menu')
  await page.getByRole('menuitem', { name: /^Plugins/ }).click()
  await expect(page.getByRole('option')).toHaveCount(1)
  await expect(row('neon-postgres')).toBeVisible()
  await page.getByRole('button', { name: 'Plugins' }).click()
  await page.getByRole('menuitem', { name: 'Anywhere' }).click()

  await page.getByRole('button', { name: 'Sort by Last used' }).click()
  await expect(page.getByRole('option').last()).toContainText(/Never ran|Added recently/)
})

test('puts what an agent lacks first, the most used on top, and what is read-only last', async () => {
  await open()
  await expect(page.getByText('Logs scanned just now')).toBeVisible()
  const names = (group: string) => page.getByRole('group', { name: group }).getByRole('option').evaluateAll((rows) => rows.map((r) => (r as HTMLElement).dataset.name))
  expect(await names('Missing in Codex')).toEqual(['ponytail', 'diagnosing-bugs', 'tdd', 'review-change', 'skill-creator'])
  expect(await names('In every agent')).toEqual(['impeccable', 'explain', 'kyant-kanban', 'webapp-testing'])
  expect(await names('From a project or plugin')).toEqual(['neon-postgres', 'bench-checklist'])
  await expect(row('impeccable')).toContainText('118')
  await expect(row('impeccable')).toContainText('31')

  // The arrow keys follow the order on the page, across the groups.
  await page.getByRole('listbox', { name: 'Skills' }).focus()
  for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowDown')
  await expect(row('impeccable')).toHaveAttribute('aria-selected', 'true')
  await page.keyboard.press('Escape')

  await page.getByRole('button', { name: 'Sort by Sessions, descending' }).click()
  expect((await names('In every agent'))[0]).toBe('webapp-testing')
})

const logos = (name: string) => row(name).locator('[role="img"]').evaluateAll((all) => all.map((e) => e.getAttribute('aria-label')))
// How far apart the logos of a row stand, in px.
const steps = (name: string) => row(name).locator('[role="img"]').evaluateAll((all) => all.map((e) => Math.round(e.getBoundingClientRect().x)).map((x, i, xs) => (i ? x - xs[i - 1] : 0)).slice(1))

test('has one column for five agents, in the same order in every row, that come apart under the pointer', async () => {
  const core = join(home.dir, 'five-agents-core')
  writeFileSync(core, fiveAgentsItems())
  chmodSync(core, 0o755)
  await open(core)
  await expect(page.getByText('Logs scanned just now')).toBeVisible()
  expect(await logos('impeccable')).toEqual(['Claude Code: has it', 'Codex: has it', 'OpenCode: has it', 'Cursor CLI: has it', 'Qwen Code: missing'])
  expect(await logos('tdd')).toEqual(['Claude Code: has it', 'Codex: missing', 'OpenCode: has it', 'Cursor CLI: has it', 'Qwen Code: has it'])
  await shot('five-agents')
  for (const [width, height] of [[1280, 1024], [960, 600]]) {
    await page.setViewportSize({ width, height })
    await page.mouse.move(5, 5)
    await expect.poll(() => steps('impeccable')).toEqual([20, 20, 20, 20])
    const figure = row('impeccable').getByText('319', { exact: true })
    const before = await figure.boundingBox()
    await row('impeccable').hover(NAME)
    await expect.poll(() => steps('impeccable')).toEqual([30, 30, 30, 30])
    expect(await steps('tdd')).toEqual([20, 20, 20, 20])
    expect(await figure.boundingBox()).toEqual(before)
    await shot(`five-agents-hover-${width}`)
    // No row is wider than its column, and the name keeps its room.
    const [strip, last] = [await row('impeccable').locator('> span').nth(1).boundingBox(), await row('impeccable').locator('[role="img"]').last().boundingBox()]
    expect(last!.x + last!.width).toBeLessThanOrEqual(strip!.x + strip!.width)
    expect((await row('impeccable').locator('> span').first().boundingBox())!.width).toBeGreaterThan(200)
  }
  await row('impeccable').getByText('319', { exact: true }).hover()
  await expect(page.locator('[data-slot="tooltip-content"][data-open]')).toHaveText('319 sessions: Claude Code 87, Codex 31, OpenCode 74, Cursor CLI 127')
})

test('keeps the logos of a row in place through a write', async () => {
  await open()
  await expect(page.getByText('Logs scanned just now')).toBeVisible()
  await row('explain').getByRole('button', { name: 'Remove explain from Claude Code' }).click()
  await expect(row('explain').getByRole('button', { name: 'Add explain to Claude Code' })).toBeVisible()
  expect(await logos('explain')).toEqual(['Claude Code: missing', 'Codex: has it']) // a second click must not land on Codex
  await page.mouse.move(5, 5)
  await expect.poll(() => steps('explain')).toEqual([20])
  expect(await logos('explain')).toEqual(['Claude Code: missing', 'Codex: has it'])
})

test('offers Add and Remove on the row under the pointer', async () => {
  await open()
  const remove = row('diagnosing-bugs').getByRole('button', { name: 'Remove diagnosing-bugs…' })
  const plus = row('diagnosing-bugs').getByRole('button', { name: 'Add diagnosing-bugs to Codex' }).locator('.lucide-plus').first()
  await expect(plus).toBeHidden()
  await expect(row('impeccable').locator('.lucide-plus').first()).toBeHidden()
  await expect(remove).toHaveCount(0)
  await row('diagnosing-bugs').hover({ position: { x: 100, y: 20 } })
  await expect(plus).toBeVisible()
  await shot('row-hover')
  await remove.click()
  await expect(page.getByRole('alertdialog')).toContainText('diagnosing-bugs')
  await expect(panel('diagnosing-bugs')).toHaveCount(0) // the click is the button's, not the row's
  await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel' }).click()
  expect(existsSync(skillFile('claude', 'diagnosing-bugs'))).toBe(true)
  await row('neon-postgres').hover({ position: { x: 100, y: 20 } })
  await expect(row('neon-postgres').getByRole('button')).toHaveCount(0)
})

test('says where a skill comes from and what its logos mean without a legend', async () => {
  await open()
  await expect(row('bench-checklist')).toContainText('spacevibe-bench · ')
  await expect(row('explain')).not.toContainText('Global')
  await row('explain').getByRole('button', { name: 'Remove explain from Codex' }).hover()
  await expect(page.locator('[data-slot="tooltip-content"][data-open]')).toHaveText('6 sessions · Remove from Codex')
  await shot('logo-has')
  await row('tdd').getByRole('button', { name: 'Add tdd to Codex' }).hover()
  await expect(page.locator('[data-slot="tooltip-content"][data-open]')).toHaveText('Missing · Add to Codex')
  await shot('logo-missing')
  await row('impeccable').getByText('1d', { exact: true }).hover()
  await expect(page.locator('[data-slot="tooltip-content"][data-open]')).toHaveText('Last used yesterday')
  await row('webapp-testing').getByText('Never', { exact: true }).hover()
  await expect(page.locator('[data-slot="tooltip-content"][data-open]')).toHaveText('Never ran')
  await row('skill-creator').getByText('New', { exact: true }).hover()
  await expect(page.locator('[data-slot="tooltip-content"][data-open]')).toHaveText(/^Added recently/)
  await row('neon-postgres').getByRole('img', { name: 'Read-only' }).hover()
  await expect(hint().getByText('Belongs to a plugin: no Add or Remove')).toBeVisible()
  await row('impeccable').click(NAME)
  await shot('selected')

  // The narrowest window keeps the logos and the numbers.
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 960, height: 600 })
  await expect(row('impeccable').getByText('118', { exact: true })).toBeVisible()
  await shot('narrow')
  await row('impeccable').click(NAME)
  await shot('narrow-selected')
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 1920, height: 1400 }) // tall enough for no scrollbar, which would shift the centre
  const [list, main] = [await page.getByRole('listbox').boundingBox(), await page.locator('main').boundingBox()]
  expect(list!.width).toBe(1040)
  expect(Math.abs(list!.x - main!.x - (main!.x + main!.width - list!.x - list!.width))).toBeLessThanOrEqual(1)
})

test('copies from a tile, and Undo takes the copy away', async () => {
  await open()
  await row('tdd').getByRole('button', { name: 'Add tdd to Codex' }).hover()
  await expect(page.locator('[data-slot="tooltip-content"][data-open]')).toHaveText('Missing · Add to Codex')
  await shot('copy-hover')
  await row('tdd').getByRole('button', { name: 'Add tdd to Codex' }).click()
  await expect(row('tdd').getByRole('button', { name: 'Remove tdd from Codex' })).toBeVisible()
  expect(readFileSync(skillFile('codex', 'tdd'))).toEqual(readFileSync(skillFile('claude', 'tdd')))
  await shot('copied')

  await toast('Added skill tdd').getByRole('button', { name: 'Undo' }).click()
  await expect(row('tdd').getByRole('button', { name: 'Add tdd to Codex' })).toBeVisible()
  expect(existsSync(skillFile('codex', 'tdd'))).toBe(false)
})

test('copies from the panel with the keyboard', async () => {
  await open()
  await expect(page.getByText('Logs scanned just now')).toBeVisible() // the scan puts the rows in another order
  await page.getByRole('listbox', { name: 'Skills' }).focus()
  await page.keyboard.press('Home')
  await expect(page.getByRole('option').first()).toHaveAttribute('aria-selected', 'true')
  await shot('keyboard')
  await row('tdd').click(NAME)
  await shot('panel')
  await panel('tdd').getByRole('button', { name: 'Add to Codex' }).press('Enter')
  await expect(toast('Added skill tdd')).toBeVisible()
  expect(existsSync(skillFile('codex', 'tdd'))).toBe(true)
  await shot('panel-toast')
  await toast('Added skill tdd').getByRole('button', { name: 'Undo' }).click()
  await expect(toast('Undone: Added skill tdd')).toBeVisible()
  await expect(toast('Undo').filter({ has: page.getByRole('button') })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(panel('tdd')).toHaveCount(0)
})

test('a click on a lit logo removes, a click on it again copies, and each is undone', async () => {
  await open()
  const before = readFileSync(skillFile('claude', 'explain'))
  const lit = row('explain').getByRole('button', { name: 'Remove explain from Claude Code' })
  const missing = row('explain').getByRole('button', { name: 'Add explain to Claude Code' })
  await expect(lit.locator('svg').first()).toHaveCSS('color', 'rgb(217, 119, 87)')
  await lit.hover()
  await expect(hint().getByText('Remove from Claude Code', { exact: true })).toBeVisible()
  await shot('remove-hover')
  await lit.click()
  await expect(missing).toBeVisible()
  await expect(page.getByRole('alertdialog')).toHaveCount(0)
  await expect(panel('explain')).toHaveCount(0) // the click is the logo's, not the row's
  expect(existsSync(skillFile('claude', 'explain'))).toBe(false)
  expect(existsSync(skillFile('codex', 'explain'))).toBe(true)
  await toast('Removed skill explain').getByRole('button', { name: 'Undo' }).click()
  await expect(lit).toBeVisible()
  expect(readFileSync(skillFile('claude', 'explain'))).toEqual(before)

  await page.mouse.move(0, 0)
  await lit.click()
  await missing.click()
  await expect(lit).toBeVisible()
  expect(existsSync(skillFile('claude', 'explain'))).toBe(true)
  await toast('Added skill explain').getByRole('button', { name: 'Undo' }).click()
  await expect(missing).toBeVisible()
  expect(existsSync(skillFile('claude', 'explain'))).toBe(false)
})

// Skills, with a core that takes its time over one method: by default the log scan, so that the list is there before its
// order by use.
async function openSlow(method = 'usage.scan', seconds = 8) {
  const slow = join(home.dir, 'slow-core')
  writeFileSync(slow, `#!/bin/sh\nwhile IFS= read -r line; do\n  case "$line" in *'"${method}"'*) sleep ${seconds} ;; esac\n  printf '%s\\n' "$line"\ndone | '${coreBinary()}' "$@"\n`)
  chmodSync(slow, 0o755)
  await open(slow)
}

test('does not move the rows under the pointer when the scan ends', async () => {
  await openSlow()
  const names = () => page.getByRole('option').evaluateAll((all) => all.map((o) => o.getAttribute('data-name')))
  await row('review-change').hover(NAME)
  const before = await names()
  await expect(page.getByText('Scanning logs…')).toBeVisible() // else the rows had their order before the pointer came
  await expect(page.getByText('Logs scanned just now')).toBeVisible({ timeout: 20_000 })
  await expect(row('ponytail')).toContainText('142')
  expect(await names()).toEqual(before)
  await page.mouse.move(5, 5)
  await expect(page.getByRole('option').first()).toHaveAttribute('data-name', 'ponytail')
  expect(await names()).not.toEqual(before)
})

test('does not move the rows while the arrow keys go through them', async () => {
  await openSlow()
  const names = () => page.getByRole('option').evaluateAll((all) => all.map((o) => o.getAttribute('data-name')))
  await expect(page.getByRole('option').first()).toBeVisible()
  await page.getByRole('listbox', { name: 'Skills' }).focus()
  await page.keyboard.press('Home')
  const before = await names()
  await expect(page.getByText('Scanning logs…')).toBeVisible()
  await expect(page.getByText('Logs scanned just now')).toBeVisible({ timeout: 20_000 })
  await expect(row('ponytail')).toContainText('142')
  expect(await names()).toEqual(before)
  await page.keyboard.press('ArrowDown') // the row that was next when the person looked
  await expect(row(before[1]!)).toHaveAttribute('aria-selected', 'true')
  await page.getByRole('textbox', { name: 'Filter skills' }).focus()
  await expect(page.getByRole('option').first()).toHaveAttribute('data-name', 'ponytail')
  expect(await names()).not.toEqual(before)
})

test('does not move the rows under the pointer when the person adds a skill', async () => {
  await open()
  await expect(page.getByText('Logs scanned just now')).toBeVisible()
  const names = () => page.getByRole('option').evaluateAll((all) => all.map((o) => o.getAttribute('data-name')))
  const before = await names()
  const missing = page.getByRole('group', { name: 'Missing in Codex' })
  const name = (await missing.getByRole('option').first().getAttribute('data-name'))!
  await row(name).getByRole('button', { name: `Add ${name} to Codex` }).click()
  await expect(row(name).getByRole('button', { name: `Remove ${name} from Codex` })).toBeVisible()
  await expect(missing).toContainText('Missing in Codex4')
  expect(await names()).toEqual(before)
  await page.mouse.move(5, 5)
  await expect.poll(names).not.toEqual(before)
})

// A skill made outside Winch, which reads the folders again when its window comes to the front.
async function addOutside(name: string) {
  const dir = join(home.dir, '.claude', 'skills', name)
  mkdirSync(dir)
  writeFileSync(join(dir, 'SKILL.md'), `---\nname: ${name}\ndescription: New.\n---\n`)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(metric('All skills: 12')).toBeVisible()
}

test('a new skill waits for the pointer to leave, so no row moves under it', async () => {
  await open()
  await expect(page.getByText('Logs scanned just now')).toBeVisible()
  await row('explain').hover(NAME)
  const before = await row('explain').boundingBox()
  await addOutside('aaa-new')
  await expect(row('aaa-new')).toHaveCount(0)
  expect(await row('explain').boundingBox()).toEqual(before)
  await page.mouse.move(5, 5)
  await expect(row('aaa-new')).toBeVisible()
})

test('holds the rows that a scroll or a closed dialog brought under a still pointer', async () => {
  await open()
  await page.setViewportSize({ width: 1280, height: 700 })
  await expect(page.getByText('Logs scanned just now')).toBeVisible()
  await page.locator('main h1').hover()
  await page.mouse.wheel(0, 400)
  await expect.poll(() => page.locator('main :hover[role="option"]').count()).toBe(1)
  await addOutside('aaa-new')
  await expect(row('aaa-new')).toHaveCount(0)
})

test('keeps the dialog and the panel of a row that left the filter', async () => {
  await open()
  await metric('Missing in Codex').click()
  await row('ponytail').click(NAME)
  await row('ponytail').getByRole('button', { name: 'Add ponytail to Codex' }).click()
  await expect(row('ponytail').getByRole('button', { name: 'Remove ponytail from Codex' })).toBeVisible()
  await page.mouse.move(5, 5)
  await expect(row('ponytail')).toHaveCount(0)
  await panel('ponytail').getByRole('button', { name: 'Remove…', exact: true }).click()
  await expect(page.getByRole('alertdialog')).toBeVisible()
  await page.mouse.move(8, 8)
  await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel' }).click()
  await page.getByRole('button', { name: 'Sort by Last used' }).click()
  await expect(panel('ponytail')).toBeVisible()
  await metric('Never ran').click()
  await expect(panel('ponytail')).toHaveCount(0)
  await metric('Missing in Codex').click()
  await expect(row('tdd')).toBeVisible()
  await expect(panel('ponytail')).toHaveCount(0)
})

test('a double click on a logo acts once', async () => {
  await open()
  await row('explain').getByRole('button', { name: 'Remove explain from Codex' }).dblclick()
  await expect(row('explain').getByRole('button', { name: 'Add explain to Codex' })).toBeEnabled()
  await expect(toast('Added skill explain')).toHaveCount(0)
  expect(existsSync(skillFile('codex', 'explain'))).toBe(false)
})

test('asks before the last agent loses a skill', async () => {
  await open()
  const last = row('tdd').getByRole('button', { name: 'Remove tdd from Claude Code…' })
  await last.hover()
  await expect(hint().getByText('no other agent has it')).toBeVisible()
  await last.click()
  const dialog = page.getByRole('alertdialog')
  await expect(dialog).toContainText('Claude Code will no longer have it.')
  await shot('ask-last')
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  expect(existsSync(skillFile('claude', 'tdd'))).toBe(true)
  await last.click()
  await dialog.getByRole('button', { name: 'Remove' }).click()
  await expect(row('tdd')).toHaveCount(0)
  expect(existsSync(skillFile('claude', 'tdd'))).toBe(false)
  await toast('Removed skill tdd').getByRole('button', { name: 'Undo' }).click()
  await expect(last).toBeVisible()
  expect(existsSync(skillFile('claude', 'tdd'))).toBe(true)
})

test('asks before a click breaks the link another agent reads through', async () => {
  const [mine, theirs] = ['.claude', '.codex'].map((agent) => join(home.dir, agent, 'skills', 'explain'))
  const real = join(home.dir, 'dotfiles-explain')
  renameSync(mine, real)
  symlinkSync(real, mine)
  rmSync(theirs, { recursive: true })
  symlinkSync(mine, theirs)
  await open()
  await row('explain').getByRole('button', { name: 'Remove explain from Claude Code…' }).click()
  const dialog = page.getByRole('alertdialog')
  await expect(dialog.getByRole('checkbox', { checked: true })).toHaveCount(2)
  await expect(dialog).toContainText('Claude Code and Codex will no longer have it.')
  await shot('ask-shared')
  await dialog.getByRole('button', { name: 'Remove' }).click()
  await expect(row('explain')).toHaveCount(0)
  expect(existsSync(join(real, 'SKILL.md'))).toBe(true)
  await toast('Removed skill explain').getByRole('button', { name: 'Undo' }).click()
  await expect(row('explain')).toBeVisible()
  expect(existsSync(skillFile('codex', 'explain'))).toBe(true)
})

test('refuses a click when the files changed since the list was read', async () => {
  await open()
  const lit = row('explain').getByRole('button', { name: 'Remove explain from Claude Code', exact: true })
  await expect(page.getByText('Logs scanned just now')).toBeVisible() // the list is read once more when the scan ends
  await expect(lit).toBeVisible()
  rmSync(join(home.dir, '.codex', 'skills', 'explain'), { recursive: true })
  await lit.click()
  await expect(toast('explain changed since the list was read, so nothing was removed.')).toBeVisible()
  expect(existsSync(skillFile('claude', 'explain'))).toBe(true)
  await expect(row('explain').getByRole('button', { name: 'Remove explain from Claude Code…' })).toBeVisible() // now the last one
})

test('the logo in the panel works from the keyboard', async () => {
  await open()
  await row('explain').click(NAME)
  await panel('explain').getByRole('button', { name: 'Remove explain from Codex' }).press('Enter')
  await expect(panel('explain').getByRole('button', { name: 'Add explain to Codex' })).toBeVisible()
  expect(existsSync(skillFile('codex', 'explain'))).toBe(false)
  await expect(panel('explain')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(panel('explain')).toHaveCount(0)
})

test('keeps the focus in the panel while a write from the keyboard runs', async () => {
  await openSlow('loadout.removeFrom', 3)
  await row('explain').click(NAME)
  const logo = panel('explain').getByRole('button', { name: 'Remove explain from Codex' })
  await logo.press('Enter')
  await expect(logo).toBeDisabled()
  await expect(panel('explain')).toBeFocused({ timeout: 1000 })
  await expect(logo).toBeDisabled() // the write was still running
  await expect(panel('explain').getByRole('button', { name: 'Add explain to Codex' })).toBeEnabled()
  await expect(panel('explain')).toBeFocused()
})

test('removes from the picked agents, and Undo puts the files back', async () => {
  await open()
  const before = [readFileSync(skillFile('claude', 'explain')), readFileSync(skillFile('codex', 'explain'))]
  await row('explain').click(NAME)
  await panel('explain').getByRole('button', { name: 'Remove…', exact: true }).click()
  const dialog = page.getByRole('alertdialog')
  const confirm = dialog.getByRole('button', { name: 'Remove' })
  await expect(dialog.getByRole('checkbox', { checked: true })).toHaveCount(0)
  await expect(confirm).toBeDisabled()
  await dialog.getByRole('checkbox', { name: 'Claude Code' }).click()
  await dialog.getByRole('checkbox', { name: 'Codex' }).click()
  await expect(dialog).toContainText('Claude Code and Codex will no longer have it.')
  await expect(dialog.getByRole('list', { name: 'Removes' }).getByRole('listitem')).toHaveText(['~/.claude/skills/explain', '~/.codex/skills/explain'])
  await shot('remove-dialog')
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  expect(existsSync(skillFile('claude', 'explain'))).toBe(true)

  await panel('explain').getByRole('button', { name: 'Remove…', exact: true }).click()
  await dialog.getByRole('checkbox', { name: 'Codex' }).click()
  await expect(dialog).toContainText('Codex will no longer have it.')
  await confirm.click()
  await expect(row('explain').getByRole('button', { name: 'Add explain to Codex' })).toBeVisible()
  expect(existsSync(skillFile('codex', 'explain'))).toBe(false)
  expect(existsSync(skillFile('claude', 'explain'))).toBe(true)

  await toast('Removed skill explain').getByRole('button', { name: 'Undo' }).click()
  await expect(row('explain').getByRole('img', { name: 'Codex: has it' })).toBeVisible()
  expect([readFileSync(skillFile('claude', 'explain')), readFileSync(skillFile('codex', 'explain'))]).toEqual(before)
})

test('removes a file two agents share from both or none', async () => {
  rmSync(join(home.dir, '.codex', 'skills', 'explain'), { recursive: true })
  symlinkSync(join(home.dir, '.claude', 'skills', 'explain'), join(home.dir, '.codex', 'skills', 'explain'))
  await open()
  await row('explain').click(NAME)
  await panel('explain').getByRole('button', { name: 'Remove…', exact: true }).click()
  const dialog = page.getByRole('alertdialog')
  await dialog.getByRole('checkbox', { name: /^Claude Code/ }).click()
  await expect(dialog.getByRole('checkbox', { name: /^Codex/ })).toBeChecked()
  await shot('remove-shared')
  await dialog.getByRole('checkbox', { name: /^Claude Code/ }).click()
  await expect(dialog.getByRole('list', { name: 'Removes' }).getByRole('listitem')).toHaveText(['~/.codex/skills/explain'])
  await dialog.getByRole('checkbox', { name: /^Claude Code/ }).click()
  await dialog.getByRole('button', { name: 'Remove' }).click()
  await expect(row('explain')).toHaveCount(0)
  await toast('Removed skill explain').getByRole('button', { name: 'Undo' }).click()
  await expect(row('explain')).toBeVisible()
  expect(existsSync(skillFile('codex', 'explain'))).toBe(true)
})

test('never carries an open Remove dialog over to another skill', async () => {
  await open()
  await row('tdd').click(NAME)
  await panel('tdd').getByRole('button', { name: 'Remove…', exact: true }).click()
  await expect(page.getByRole('alertdialog')).toBeVisible()
  const away = join(home.dir, 'tdd-away')
  renameSync(join(home.dir, '.claude', 'skills', 'tdd'), away)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(row('tdd')).toHaveCount(0)
  await row('explain').click(NAME)
  await expect(panel('explain')).toBeVisible()
  await expect(page.getByRole('alertdialog')).toHaveCount(0)
})

test('offers Undo again when it fails', async () => {
  await open()
  await row('tdd').click(NAME)
  await panel('tdd').getByRole('button', { name: 'Remove…', exact: true }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Remove' }).click()
  await expect(toast('Removed skill tdd')).toBeVisible()
  const folder = join(home.dir, '.claude', 'skills', 'tdd')
  mkdirSync(folder) // something else took the path
  await toast('Removed skill tdd').getByRole('button', { name: 'Undo' }).click()
  await expect(toast('Not undone: Removed skill tdd')).toBeVisible()
  rmSync(folder, { recursive: true })
  await toast('Not undone: Removed skill tdd').getByRole('button', { name: 'Undo' }).click()
  await expect(row('tdd')).toBeVisible()
  expect(existsSync(skillFile('claude', 'tdd'))).toBe(true)
})

test('keeps a choice when an agent drops out under the open Remove dialog', async () => {
  await open()
  await row('explain').click(NAME)
  await panel('explain').getByRole('button', { name: 'Remove…', exact: true }).click()
  const dialog = page.getByRole('alertdialog')
  await dialog.getByRole('checkbox', { name: 'Codex' }).click()
  rmSync(join(home.dir, '.codex', 'skills', 'explain'), { recursive: true })
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(dialog.getByRole('checkbox')).toHaveCount(1)
  await expect(dialog.getByRole('button', { name: 'Remove' })).toBeDisabled()
  await dialog.getByRole('checkbox', { name: 'Claude Code' }).click()
  await expect(dialog.getByRole('button', { name: 'Remove' })).toBeEnabled()
})

test('a double click opens one skill, in a wide and in a narrow window', async () => {
  await open()
  for (const width of [1280, 1000]) {
    await page.setViewportSize({ width, height: 1024 })
    await row('tdd').dblclick(NAME)
    await expect(panel('tdd')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(panel('tdd')).toHaveCount(0)
  }
})

test('says which other name keeps a skill from being removed', async () => {
  const foo = join(home.dir, '.claude', 'skills', 'foo')
  mkdirSync(foo)
  writeFileSync(join(foo, 'SKILL.md'), 'No name here\n')
  symlinkSync(foo, join(home.dir, '.codex', 'skills', 'bar'))
  await open()
  await row('foo').click(NAME)
  await expect(panel('foo')).toContainText('Cannot be removed: another agent reads it as bar')
})

test('offers no write on plugin and project skills', async () => {
  await open()
  for (const [name, why] of [['neon-postgres', 'it belongs to a plugin'], ['bench-checklist', 'it belongs to a project']]) {
    await row(name).click(NAME)
    await expect(panel(name)).toContainText(why)
    await expect(panel(name).getByRole('button', { name: /Add|Remove/ })).toHaveCount(0)
    await expect(row(name).getByRole('button')).toHaveCount(0)
    await row(name).getByRole('img', { name: 'Claude Code: has it' }).hover()
    await expect(hint().getByText(`Read-only: ${why}`, { exact: true })).toBeVisible()
    await shot(name)
  }
})

test('says a folder could not be read instead of calling its skills missing', async () => {
  const locked = join(home.dir, '.codex', 'skills')
  chmodSync(locked, 0o000)
  try {
    await open()
    await expect(row('tdd').getByRole('img', { name: 'Codex: not known, some of its files could not be read' })).toBeVisible()
    await expect(metric('Missing in Codex: not known, some files unreadable')).toBeDisabled()
    await expect(page.getByRole('list', { name: 'Could not be read' })).toContainText('~/.codex/skills')
    await expect(row('tdd').getByRole('button')).toHaveCount(1) // Claude Code's; nothing can be done for Codex
    await row('tdd').getByRole('button', { name: 'Remove tdd from Claude Code…' }).hover()
    await expect(hint().getByText('no other agent is known to have it')).toBeVisible()
    await shot('unreadable')
  } finally {
    chmodSync(locked, 0o755)
  }
})

// Codex reads two skills folders. With one locked, the copy in the other can go, but a copy in the locked one stays.
for (const [lockedName, locked, open_] of [
  ['its own folder', ['.codex', 'skills'], ['.agents', 'skills']],
  ['the shared folder', ['.agents', 'skills'], ['.codex', 'skills']],
] as const) {
  test(`does not say Codex loses a skill while ${lockedName} cannot be read`, async () => {
    const copy = (folder: readonly string[]) => join(home.dir, ...folder, 'two-homes')
    for (const folder of [locked, open_]) {
      mkdirSync(copy(folder), { recursive: true })
      writeFileSync(join(copy(folder), 'SKILL.md'), '---\nname: two-homes\ndescription: In both Codex folders\n---\nBody\n')
    }
    chmodSync(join(home.dir, ...locked), 0o000)
    try {
      await open()
      await row('two-homes').getByRole('button', { name: 'Remove two-homes from Codex…' }).click()
      const dialog = page.getByRole('alertdialog')
      await expect(dialog).toContainText('Codex may still have it, because some of its files could not be read.')
      await expect(dialog).not.toContainText('will no longer have it')
      await expect(dialog.getByRole('list', { name: 'Removes' })).toHaveText(`~/${open_.join('/')}/two-homes`)
      await shot(`remove-unreadable-${locked[0].slice(1)}`)
      await dialog.getByRole('button', { name: 'Remove', exact: true }).click()
      await expect(row('two-homes')).toHaveCount(0)
      expect(existsSync(copy(open_))).toBe(false)
    } finally {
      chmodSync(join(home.dir, ...locked), 0o755)
    }
    expect(existsSync(join(copy(locked), 'SKILL.md'))).toBe(true)
  })
}

test('lays the panel over the list in the smallest window', async () => {
  await open()
  await page.setViewportSize({ width: 960, height: 600 })
  await row('tdd').click(NAME)
  const box = await panel('tdd').boundingBox()
  expect(box!.x + box!.width).toBe(960)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(960)
  await shot('small')
})
