// The MCP servers page of the built app on a synthetic home (MS4): what it shows, and that every write reaches the config
// file and Undo takes it back byte for byte (EP-R3). WINCH_SHOT_DIR also writes a picture of each state.
import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { coreBinary, makeFixtureHome, type FixtureHome } from '../fixture'
import { launchApp } from '../launch'
import { addMockMcp, addSentry, mcpPaths } from '../mcp-home'

let home: FixtureHome
let app: ElectronApplication
let page: Page

const row = (name: string) => page.locator(`[role="option"][data-name="${name}"]`)
const panel = (name: string) => page.getByRole('complementary', { name })
const agent = (name: string, id: string) => panel(name).locator(`[data-agent="${id}"]`)
const toast = (text: string) => page.locator('[data-sonner-toast]').filter({ hasText: text, hasNotText: 'Undone' })
const dialog = () => page.getByRole('alertdialog')
const files = () => [mcpPaths(home).claude, mcpPaths(home).codex]
const contents = () => files().map((f) => readFileSync(f, 'utf8'))
const claudeJson = () => JSON.parse(readFileSync(mcpPaths(home).claude, 'utf8'))
const picker = () => page.locator('[data-slot="popover-content"]')

async function shot(name: string) {
  const dir = process.env.WINCH_SHOT_DIR
  if (!dir) return
  mkdirSync(dir, { recursive: true })
  await page.waitForTimeout(250) // let open and close animations finish
  await page.screenshot({ path: join(dir, `mcp-${name}.png`) })
}

async function undo(text: string) {
  await toast(text).getByRole('button', { name: 'Undo' }).click()
  await expect(page.locator('[data-sonner-toast]').filter({ hasText: `Undone: ${text}` })).toBeVisible()
}

async function open(core?: string) {
  app = await launchApp(home.env, { core })
  page = await app.firstWindow()
  await page.setViewportSize({ width: 1280, height: 1024 })
  await page.locator('[data-slot="sidebar-menu-button"]').filter({ has: page.getByText('MCP servers', { exact: true }) }).click()
  await expect(row('linear')).toBeVisible() // the first read is over: what comes after it is new
  await expect(page.locator('main')).not.toContainText('Scanning', { timeout: 20_000 })
  // Sentry arrives after the first read, so it is the one server too new for the logs.
  addSentry(home)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(row('sentry')).toBeVisible()
  await expect(page.locator('main')).not.toContainText('Scanning', { timeout: 20_000 })
}

test.beforeEach(() => {
  home = makeFixtureHome()
  addMockMcp(home, { sentry: false })
})

test.afterEach(async () => {
  await app.close()
  home.remove()
})

test('lists the servers, what runs without asking and when each was used', async () => {
  await open()
  await expect(page.locator('main h1')).toHaveText('MCP servers')
  await expect(page.getByText(/^5 remote, 7 local · prompts checked in Claude Code only · env and header values hidden · usage since /)).toBeVisible()
  await expect(page.getByRole('option')).toHaveCount(12)
  for (const name of ['All servers: 12, 9 global', 'Runs without asking: 1, in spacevibe-api', 'Script missing: 1', 'Turned off: 2', 'Never ran: 2']) {
    await expect(page.getByRole('button', { name, exact: true })).toBeVisible()
  }
  await page.getByRole('button', { name: 'Show', exact: true }).click()
  await expect(page.getByRole('menuitem', { name: /^Remote\s*5$/ })).toBeVisible()
  await page.getByRole('menuitem', { name: /^Missing in Codex\s*3$/ }).click()
  await expect(page.getByRole('option')).toHaveCount(3)
  await page.getByRole('button', { name: /^All servers/ }).click()
  await expect(row('asana')).toContainText('Remote · SSE · mcp.asana.com')
  await expect(row('jira')).toContainText('script missing · Local · node ~/tools/jira-mcp/dist/index.js · 1 hidden value')
  await expect(row('linear')).toContainText('off in spacevibe-academy')
  await expect(row('figma')).toContainText('figma plugin · Remote · mcp.figma.com')
  await expect(row('filesystem')).toContainText('spacevibe-academy · shared · waiting for approval')
  await expect(row('memory')).toContainText('Never')
  await expect(row('sentry')).toContainText('Added recently')
  await expect(row('figma').getByRole('button')).toHaveCount(0)
  await shot('list')

  await row('linear').click()
  await expect(panel('linear')).toContainText('https://mcp.linear.app/mcp')
  await expect(panel('linear')).toContainText('On in every project except spacevibe-academy.')
  await expect(panel('linear')).toContainText('mcp__linear__create_issue')
  await expect(panel('linear')).toContainText('No other Claude Code rule in the files read names this server.')
  await shot('panel')
  await panel('linear').getByRole('button', { name: /^Rules, for/ }).click()
  await expect(page.locator('main')).toHaveAttribute('data-page', 'rules')

  await page.locator('[data-slot="sidebar-menu-button"]').filter({ has: page.getByText('MCP servers', { exact: true }) }).click()
  await row('filesystem').click()
  await expect(panel('filesystem')).toContainText('Approve it in Claude Code')
  await expect(panel('filesystem').getByRole('button', { name: /Remove|Add|Approve$/ })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.getByRole('textbox', { name: 'Filter servers' }).fill('zzz')
  await expect(page.getByText('No server matches this filter.')).toBeVisible()

  expect(await page.content()).not.toContain('fixture-secret')
})

test('adds a server both ways, and Undo takes each one away', async () => {
  await open()
  const before = contents()
  await row('linear').click()
  await expect(agent('linear', 'codex')).toContainText('Missing · goes into ~/.codex/config.toml')
  await agent('linear', 'codex').getByRole('button', { name: 'Add to Codex' }).click()
  await expect(toast('Added the MCP server linear to Codex')).toBeVisible()
  expect(readFileSync(mcpPaths(home).codex, 'utf8')).toContain('[mcp_servers.linear]')
  expect(await page.content()).not.toContain('fixture-secret')
  await undo('Added the MCP server linear to Codex')
  await expect.poll(contents).toEqual(before)

  await row('exa').getByRole('button', { name: 'Add exa to Claude Code' }).click()
  await expect(row('exa').getByRole('button', { name: 'Remove exa from Claude Code' })).toBeVisible()
  expect(claudeJson().mcpServers.exa.env.EXA_API_KEY).toBe('fixture-secret-exa')
  await undo('Added the MCP server exa to Claude Code')
  await expect.poll(contents).toEqual(before)
})

test('removes a server from one agent at once, and from both after asking', async () => {
  await open()
  const before = contents()
  await row('github').getByRole('button', { name: 'Remove github from Codex' }).click()
  await expect(row('github').getByRole('button', { name: 'Add github to Codex' })).toBeVisible()
  await undo('Removed the MCP server github from Codex')
  await expect.poll(contents).toEqual(before)

  await row('github').click()
  await panel('github').getByRole('button', { name: 'Remove…', exact: true }).click()
  await expect(dialog().getByRole('button', { name: 'Remove' })).toBeDisabled()
  await dialog().getByRole('checkbox', { name: 'Claude Code' }).click()
  await dialog().getByRole('checkbox', { name: 'Codex' }).click()
  await expect(dialog()).toContainText('Claude Code and Codex will no longer have it. Its hidden values go with it. You can undo this for 10 seconds, and in Settings for up to 30 days.')
  await expect(dialog()).toContainText('Entries to remove (2)')
  await expect(dialog().getByRole('listitem')).toHaveCount(2)
  await shot('remove')
  await dialog().getByRole('button', { name: 'Remove' }).click()
  await expect(row('github')).toHaveCount(0)
  await undo('Removed the MCP server github from Claude Code and Codex')
  await expect(row('github')).toBeVisible()
  await expect.poll(contents).toEqual(before)
})

test('turns a server off and on in a project, and Undo takes it back', async () => {
  await open()
  const { api, academy } = mcpPaths(home)
  const before = contents()
  await row('linear').click()
  await panel('linear').getByRole('button', { name: 'Turn off in a project…' }).click()
  await picker().getByRole('option', { name: /spacevibe-api/ }).click()
  await expect(panel('linear')).toContainText('On in every project except')
  await expect.poll(() => claudeJson().projects[api].disabledMcpServers).toEqual(['linear'])
  await undo('Turned off the MCP server linear in spacevibe-api')
  await expect.poll(contents).toEqual(before)

  await panel('linear').getByRole('switch', { name: 'linear in spacevibe-academy' }).click()
  await expect(panel('linear')).toContainText('On in every project.')
  await expect.poll(() => claudeJson().projects[academy].disabledMcpServers ?? []).toEqual([])
  await undo('Turned on the MCP server linear in spacevibe-academy')
  await expect.poll(contents).toEqual(before)
})

test("turns Codex's server on, and Undo turns it off again", async () => {
  await open()
  const before = contents()
  await row('playwright').click()
  const toggle = panel('playwright').getByRole('switch', { name: 'playwright in Codex' })
  await expect(toggle).not.toBeChecked()
  await toggle.click()
  await expect(toggle).toBeChecked()
  await expect.poll(() => contents()[1]).not.toContain('enabled = false')
  await undo('Turned on the MCP server playwright in Codex')
  await expect(toggle).not.toBeChecked()
  await expect.poll(contents).toEqual(before)
})

test('removes nothing when the last copy would go and the list on the page did not say so', async () => {
  await open()
  const { claude, codex } = mcpPaths(home)
  const before = readFileSync(claude, 'utf8')
  const logo = row('github').getByRole('button', { name: /^Remove github from Claude Code/ })
  await expect(logo).toHaveAccessibleName('Remove github from Claude Code') // at once: Codex has it too
  writeFileSync(codex, readFileSync(codex, 'utf8').replace(/\[mcp_servers\.github\]\n(?:[^[\n].*\n)+/, ''))
  await logo.click()
  await expect(page.locator('[data-sonner-toast]').filter({ hasText: 'github changed since the list was read, so nothing was removed.' })).toBeVisible()
  expect(readFileSync(claude, 'utf8')).toBe(before)
  await expect(logo).toHaveAccessibleName('Remove github from Claude Code…') // the list is new: now it asks
  await logo.click()
  await expect(dialog()).toContainText('github')
  await dialog().getByRole('button', { name: 'Remove' }).click()
  await expect(row('github')).toHaveCount(0)
  await undo('Removed the MCP server github from Claude Code')
  await expect.poll(() => readFileSync(claude, 'utf8')).toBe(before)
})

test('removes a server from one agent while the other one, which has it too, is turned off', async () => {
  await open()
  const goTo = (label: string) => page.locator('[data-slot="sidebar-menu-button"]').filter({ has: page.getByText(label, { exact: true }) }).click()
  await goTo('Agents')
  await page.getByRole('switch', { name: 'Show Codex in Winch' }).click()
  await expect(toast('Turned off Codex')).toBeVisible()
  await goTo('MCP servers')
  await expect(row('sentry')).toHaveCount(0) // only Codex has it
  const before = contents()
  await row('github').getByRole('button', { name: /^Remove github from Claude Code/ }).click()
  await dialog().getByRole('button', { name: 'Remove' }).click()
  await expect(toast('Removed the MCP server github from Claude Code')).toBeVisible()
  await expect(row('github')).toHaveCount(0)
  expect(claudeJson().mcpServers).not.toHaveProperty('github')
  expect(contents()[1]).toBe(before[1])
  await undo('Removed the MCP server github from Claude Code')
  await expect.poll(contents).toEqual(before)
})

test('keeps the last copy when the Undo of an Add would take it, and says why', async () => {
  await open()
  await row('linear').getByRole('button', { name: 'Add linear to Codex' }).click()
  await row('linear').getByRole('button', { name: 'Remove linear from Claude Code', exact: true }).click()
  await expect(toast('Removed the MCP server linear from Claude Code')).toBeVisible()
  const { codex } = mcpPaths(home)
  await toast('Removed the MCP server linear from Claude Code').hover() // spreads the toasts: the older one is under it
  await toast('Added the MCP server linear to Codex').getByRole('button', { name: 'Undo' }).click()
  await expect(page.locator('[data-sonner-toast]').filter({ hasText: 'Not undone: Added the MCP server linear to Codex' })).toContainText('Only Codex has linear now, so Undo would take its last copy.')
  expect(readFileSync(codex, 'utf8')).toContain('[mcp_servers.linear]')
  await shot('undo-refused')
})

test('a read of the list leaves the focus on its button, and a write holds the buttons until the list is new', async () => {
  const slow = join(home.dir, 'slow-core') // each read of the servers takes a second
  writeFileSync(slow, `#!/bin/sh\nwhile IFS= read -r line; do\n  case "$line" in *'"mcp.rows"'*) sleep 1 ;; esac\n  printf '%s\\n' "$line"\ndone | '${coreBinary()}' "$@"\n`)
  chmodSync(slow, 0o755)
  await open(slow)
  await row('linear').click({ position: { x: 40, y: 20 } })
  await page.mouse.move(5, 5) // a new row waits for the pointer to leave the list
  const add = panel('linear').getByRole('button', { name: 'Add to Codex' })
  await add.focus()
  // Every time the button is turned on or off, in order.
  await add.evaluate((button) => {
    const seen: string[] = ((window as unknown as { seen: string[] }).seen = [])
    new MutationObserver(() => seen.push((button as HTMLButtonElement).disabled ? 'off' : 'on')).observe(button, { attributes: true, attributeFilter: ['disabled'] })
  })
  const seen = () => page.evaluate(() => (window as unknown as { seen: string[] }).seen)
  const claude = claudeJson()
  claude.mcpServers.later = claude.mcpServers.linear
  writeFileSync(mcpPaths(home).claude, JSON.stringify(claude))
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(row('later')).toBeVisible()
  expect(await seen()).toEqual([])
  await expect(add).toBeFocused()

  await add.press('Enter')
  await expect(toast('Added')).toBeVisible()
  await expect(add).toHaveCount(0) // the list is new: Codex has it
  expect(await seen()).toEqual(['off'])
  await expect(panel('linear')).toBeFocused()
})

test('shows the servers also when the page is opened while a write runs', async () => {
  const slow = join(home.dir, 'slow-core') // the copy takes four seconds, everything else goes on
  writeFileSync(slow, `#!/bin/sh\nwhile IFS= read -r line; do\n  case "$line" in *'"mcp.copy"'*) (sleep 4; printf '%s\\n' "$line") & ;; *) printf '%s\\n' "$line" ;; esac\ndone | '${coreBinary()}' "$@"\n`)
  chmodSync(slow, 0o755)
  await open(slow)
  await row('linear').getByRole('button', { name: 'Add linear to Codex' }).click()
  const goTo = (label: string) => page.locator('[data-slot="sidebar-menu-button"]').filter({ has: page.getByText(label, { exact: true }) }).click()
  await goTo('Skills')
  await goTo('MCP servers')
  await expect(row('linear')).toBeVisible({ timeout: 2000 })
  await expect(row('linear').getByRole('button', { name: 'Add linear to Codex' })).toBeDisabled()
  await expect(toast('Added the MCP server linear to Codex')).toHaveCount(0) // it still runs
  await expect(row('linear').getByRole('button', { name: 'Remove linear from Codex' })).toBeEnabled({ timeout: 10_000 })
})

test('keeps the rows in place under a still pointer, and the panel on a row that left the filter', async () => {
  await open()
  await page.getByRole('button', { name: 'Show', exact: true }).click()
  await page.getByRole('menuitem', { name: /^Missing in Codex/ }).click()
  const order = () => page.getByRole('option').evaluateAll((rows) => rows.map((r) => (r as HTMLElement).dataset.name))
  const before = await order()
  await row('jira').getByRole('button', { name: 'Add jira to Codex' }).click()
  await expect(row('jira').getByRole('button', { name: 'Remove jira from Codex' })).toBeVisible()
  expect(await order()).toEqual(before) // the next click at this place still means jira
  await page.locator('main h1').hover()
  await expect(row('jira')).toHaveCount(0)

  await page.getByRole('button', { name: /^Turned off/ }).click()
  await row('linear').click({ position: { x: 40, y: 20 } })
  await panel('linear').getByRole('switch', { name: 'linear in spacevibe-academy' }).click()
  await expect(panel('linear')).toContainText('On in every project.')
  await expect(row('linear')).toHaveCount(0)
})

for (const key of ['Home', 'Enter']) test(`keeps the rows in place while the keys go through them, from ${key}`, async () => {
  // A core that starts the scan of the logs late and answers everything else at once: the page waits for its own read.
  const late = join(home.dir, 'late-core')
  writeFileSync(late, `#!${process.execPath}
const core = require('node:child_process').spawn(${JSON.stringify(coreBinary())}, process.argv.slice(2), { stdio: ['pipe', 'pipe', 'inherit'] })
require('node:readline').createInterface({ input: process.stdin }).on('line', (line) => {
  setTimeout(() => core.stdin.write(line + '\\n'), JSON.parse(line).method === 'usage.scan' ? 6000 : 0)
}).on('close', () => core.stdin.end())
core.stdout.pipe(process.stdout)
core.on('exit', (code) => process.exit(code ?? 1))
`)
  chmodSync(late, 0o755)
  app = await launchApp(home.env, { core: late })
  page = await app.firstWindow()
  await page.setViewportSize({ width: 1280, height: 1024 })
  await page.locator('[data-slot="sidebar-menu-button"]').filter({ has: page.getByText('MCP servers', { exact: true }) }).click()
  const order = () => page.getByRole('option').evaluateAll((rows) => rows.map((r) => (r as HTMLElement).dataset.name!))
  await page.getByRole('button', { name: /^Sort by Last used/ }).click()
  await page.mouse.move(5, 5) // off the list, which would hold the rows too
  await page.getByRole('listbox').focus()
  await page.keyboard.press(key)
  const before = await order()
  await expect(page.getByText('Scanning logs…')).toBeVisible()
  await expect(page.getByText('Logs scanned just now')).toBeVisible({ timeout: 20_000 })
  await expect(page.locator('main')).not.toContainText('Scanning')
  expect(await order()).toEqual(before)
  await page.keyboard.press('ArrowDown') // the row that was next when the person looked
  await expect(row(before[1])).toHaveAttribute('aria-selected', 'true')
  await page.keyboard.press('Escape')
  await expect.poll(order).not.toEqual(before)
})
