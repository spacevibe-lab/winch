// The Subagents page of the built app on a synthetic home: what it shows, and that every write reaches the disk and Undo
// takes it back (SA1, SA2, EP-R3). What it shares with Skills is tested in skills.spec.ts. WINCH_SHOT_DIR also writes a
// picture of each state.
import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { makeFixtureHome, type FixtureHome } from '../fixture'
import { launchApp } from '../launch'

let home: FixtureHome
let app: ElectronApplication
let page: Page

const NAME = { position: { x: 40, y: 20 } } // on the row's name: its middle can be a logo, which is a switch
const row = (name: string) => page.locator(`[role="option"][data-name="${name}"]`)
const panel = (name: string) => page.getByRole('complementary', { name })
const toast = (text: string) => page.locator('[data-sonner-toast]').filter({ hasText: text })
const claudeFile = (name: string) => join(home.dir, '.claude', 'agents', `${name}.md`)
const codexFile = (name: string) => join(home.dir, '.codex', 'agents', `${name}.toml`)
const nav = (label: string) => page.locator('[data-slot="sidebar-menu-button"]').filter({ has: page.getByText(label, { exact: true }) })

async function shot(name: string) {
  const dir = process.env.WINCH_SHOT_DIR
  if (!dir) return
  mkdirSync(dir, { recursive: true })
  await page.waitForTimeout(250) // let open and close animations finish
  await page.screenshot({ path: join(dir, `subagents-${name}.png`) })
}

// The open tooltip only: when rows move under the pointer, one that is fading out can say the same.
const hint = () => page.locator('[data-slot="tooltip-content"][data-open]')

async function open() {
  app = await launchApp(home.env)
  page = await app.firstWindow()
  await page.setViewportSize({ width: 1280, height: 1024 })
  await nav('Subagents').click()
}

test.beforeEach(() => {
  home = makeFixtureHome()
  // The two rows of the mock the fixture has no subagent for: one only Codex has, one from a plugin.
  writeFileSync(
    codexFile('test-writer'),
    'name = "test-writer"\ndescription = "Writes unit tests for a module"\nmodel = "gpt-synthetic"\nsandbox_mode = "read-only"\ndeveloper_instructions = """\nWrite the test first.\n\nThen say \\"""done\\""".\n"""\n',
  )
  const plugin = join(home.dir, '.claude', 'plugins', 'cache', 'neon', 'agents')
  mkdirSync(plugin)
  writeFileSync(join(plugin, 'code-explorer.md'), '---\nname: code-explorer\ndescription: Maps a codebase before a change\n---\n\nSynthetic agent.\n')
})

test.afterEach(async () => {
  await app.close()
  home.remove()
})

test('lists, filters and sorts the subagents of both agents', async () => {
  await open()
  await expect(page.locator('main h1')).toHaveText('Subagents')
  await expect(page.getByRole('button', { name: 'Missing in Codex: 4, can be added' })).toBeVisible()
  await expect(page.getByText(/^Usage from logs since .+ sessions scanned$/)).toBeVisible()
  await row('code-explorer').getByRole('img', { name: 'Read-only' }).hover()
  await expect(hint().getByText('Belongs to a plugin: no Add or Remove')).toBeVisible()
  await expect(row('architect')).toContainText('Never ran')
  await expect(row('code-explorer')).toContainText('Maps a codebase before a change')
  await expect(row('code-explorer').getByText('neon plugin · ')).toBeVisible()
  await expect(row('tdd')).toHaveCount(0) // a skill
  await shot('list')

  await page.getByRole('button', { name: /^Never ran:/ }).click()
  await expect(row('architect')).toBeVisible()
  await expect(row('react-reviewer')).toHaveCount(0)
  await page.getByRole('button', { name: 'Missing in Claude Code: 1' }).click()
  await expect(page.getByRole('option')).toHaveCount(1)
  await expect(row('test-writer')).toBeVisible()
  await page.getByRole('button', { name: 'All subagents' }).click()

  await page.getByRole('textbox', { name: 'Filter subagents' }).fill('postgres')
  await expect(page.getByRole('option')).toHaveCount(1)
  await page.getByRole('textbox', { name: 'Filter subagents' }).fill('zzz')
  await expect(page.getByText('No subagent matches this filter.')).toBeVisible()
  await page.getByRole('button', { name: 'Clear Filters' }).click()

  await page.getByRole('button', { name: 'Sort by Subagent' }).click()
  await page.getByRole('button', { name: 'Sort by Subagent, ascending' }).click()
  await expect(page.getByRole('option').first()).toHaveAttribute('data-name', 'typescript-reviewer')
})

test('copies from Claude Code to Codex as a .toml file, says what is dropped, and Undo takes it away', async () => {
  writeFileSync(claudeFile('typescript-reviewer'), '---\nname: typescript-reviewer\ndescription: Type safety and async correctness review\ntools: Read, Grep\nmodel: opus\n---\n\nCheck every "any".\n')
  await open()
  await row('typescript-reviewer').click(NAME)
  const codex = panel('typescript-reviewer').locator('[data-agent="codex"]')
  await expect(codex).toContainText('Missing · goes into ~/.codex/agents')
  await expect(codex).toContainText('Keeps the name, description and instructions. Other fields, such as tools and model, are dropped.')
  await shot('panel')
  await codex.getByRole('button', { name: 'Add to Codex', exact: true }).click()
  await expect(row('typescript-reviewer').getByRole('button', { name: 'Remove typescript-reviewer from Codex' })).toBeVisible()
  await expect(codex).not.toContainText('dropped')
  expect(readFileSync(codexFile('typescript-reviewer'), 'utf8')).toBe(
    'name = "typescript-reviewer"\ndescription = "Type safety and async correctness review"\ndeveloper_instructions = "Check every \\"any\\"."\n',
  )
  await shot('copied')

  await toast('Added subagent typescript-reviewer to Codex').getByRole('button', { name: 'Undo' }).click()
  await expect(toast('Undone: Added subagent typescript-reviewer to Codex')).toBeVisible()
  await expect(codex.getByRole('button', { name: 'Add to Codex', exact: true })).toBeVisible()
  expect(existsSync(codexFile('typescript-reviewer'))).toBe(false)
})

test('copies from Codex to Claude Code as an .md file from the tile, and Undo takes it away', async () => {
  const before = readFileSync(codexFile('test-writer'))
  await open()
  const tile = row('test-writer').getByRole('button', { name: 'Add test-writer to Claude Code' })
  await tile.hover()
  await expect(hint().getByText('Add to Claude Code · some fields are dropped')).toBeVisible()
  await shot('copy-hover')
  await tile.click()
  await expect(row('test-writer').getByRole('button', { name: 'Remove test-writer from Claude Code' })).toBeVisible()
  expect(readFileSync(claudeFile('test-writer'), 'utf8')).toBe(
    '---\nname: test-writer\ndescription: "Writes unit tests for a module"\n---\n\nWrite the test first.\n\nThen say """done""".\n',
  )

  await toast('Added subagent test-writer to Claude Code').getByRole('button', { name: 'Undo' }).click()
  await expect(tile).toBeVisible()
  expect(existsSync(claudeFile('test-writer'))).toBe(false)
  expect(readFileSync(codexFile('test-writer'))).toEqual(before)
})

test('removes from the picked agents, and Undo puts the files back', async () => {
  await open()
  const files = [claudeFile('security-reviewer'), codexFile('security-reviewer')]
  const before = files.map((f) => readFileSync(f))
  const dialog = page.getByRole('alertdialog')
  await row('security-reviewer').click(NAME)
  await panel('security-reviewer').getByRole('button', { name: 'Remove…', exact: true }).click()
  await expect(dialog.getByRole('button', { name: 'Remove' })).toBeDisabled()
  await dialog.getByRole('checkbox', { name: 'Claude Code' }).click()
  await dialog.getByRole('button', { name: 'Remove' }).click()
  await expect(toast('Removed subagent security-reviewer from Claude Code')).toBeVisible()
  expect(files.map(existsSync)).toEqual([false, true])
  await toast('Removed subagent').getByRole('button', { name: 'Undo' }).click()
  await expect(row('security-reviewer').getByRole('button', { name: 'Remove security-reviewer from Claude Code' })).toBeVisible()
  expect(files.map((f) => readFileSync(f))).toEqual(before)

  await panel('security-reviewer').getByRole('button', { name: 'Remove…', exact: true }).click()
  await dialog.getByRole('checkbox', { name: 'Claude Code' }).click()
  await dialog.getByRole('checkbox', { name: 'Codex' }).click()
  await expect(dialog.getByRole('list', { name: 'Removes' }).getByRole('listitem')).toHaveText([
    '~/.claude/agents/security-reviewer.md',
    '~/.codex/agents/security-reviewer.toml',
  ])
  await shot('remove-dialog')
  await dialog.getByRole('button', { name: 'Remove' }).click()
  await expect(row('security-reviewer')).toHaveCount(0)
  expect(files.map(existsSync)).toEqual([false, false])
  await toast('from Claude Code and Codex').getByRole('button', { name: 'Undo' }).click()
  await expect(row('security-reviewer')).toBeVisible()
  expect(files.map((f) => readFileSync(f))).toEqual(before)
})

test('a click on a lit logo removes at once, and Undo brings back the fields a copy would drop', async () => {
  const file = claudeFile('security-reviewer')
  writeFileSync(file, '---\nname: security-reviewer\ndescription: OWASP-style vulnerability review\ntools: Read\nmodel: opus\n---\n\nLook for injection.\n')
  const before = readFileSync(file)
  await open()
  const lit = row('security-reviewer').getByRole('button', { name: 'Remove security-reviewer from Claude Code' })
  await expect(page.getByText('Logs scanned just now')).toBeVisible()
  await lit.click()
  await expect(row('security-reviewer').getByRole('button', { name: 'Add security-reviewer to Claude Code' })).toBeVisible()
  await expect(page.getByRole('alertdialog')).toHaveCount(0)
  expect([file, codexFile('security-reviewer')].map(existsSync)).toEqual([false, true])
  await toast('Removed subagent security-reviewer from Claude Code').getByRole('button', { name: 'Undo' }).click()
  await expect(lit).toBeVisible()
  expect(readFileSync(file)).toEqual(before)
})

test('says before "off" that a new copy is the other version, and a refused Undo says what to undo first', async () => {
  const files = [claudeFile('security-reviewer'), codexFile('security-reviewer')]
  const before = files.map((f) => readFileSync(f, 'utf8'))
  await open()
  const off = row('security-reviewer').getByRole('button', { name: 'Remove security-reviewer from Claude Code' })
  await expect(page.getByText('Logs scanned just now')).toBeVisible()
  await off.hover()
  await expect(hint().getByText("Remove from Claude Code · only Undo brings this version back, adding it again uses Codex's")).toBeVisible()
  await shot('off-hover')
  await off.click()
  await row('security-reviewer').getByRole('button', { name: 'Add security-reviewer to Claude Code' }).click()
  await expect(off).toBeVisible()
  expect(readFileSync(files[0], 'utf8')).not.toBe(before[0])

  await toast('Added subagent security-reviewer').hover() // the older toast is under it until the pointer is there
  await toast('Removed subagent security-reviewer').getByRole('button', { name: 'Undo' }).click()
  const refused = toast('Not undone: Removed subagent security-reviewer from Claude Code')
  await expect(refused).toContainText('If a later change put it there, undo that one first.')
  await shot('undo-refused')
  await refused.hover()
  await toast('Added subagent security-reviewer').getByRole('button', { name: 'Undo' }).click()
  await expect(row('security-reviewer').getByRole('button', { name: 'Add security-reviewer to Claude Code' })).toBeVisible()
  await toast('Undone: Added subagent security-reviewer').hover()
  await refused.getByRole('button', { name: 'Undo' }).click()
  await expect(off).toBeVisible()
  expect(files.map((f) => readFileSync(f, 'utf8'))).toEqual(before)
})

test('asks before one click removes two files that share a name', async () => {
  const old = claudeFile('a-security-old')
  writeFileSync(old, '---\nname: security-reviewer\ndescription: An older one\n---\n\nOld.\n')
  await open()
  await row('security-reviewer').getByRole('button', { name: 'Remove security-reviewer from Claude Code…' }).click()
  const dialog = page.getByRole('alertdialog')
  await expect(dialog.getByRole('list', { name: 'Removes' }).getByRole('listitem')).toHaveCount(2)
  await expect(dialog.getByRole('checkbox', { name: 'Claude Code' })).toBeChecked()
  await shot('two-files')
  expect([old, claudeFile('security-reviewer')].map(existsSync)).toEqual([true, true])
  await dialog.getByRole('button', { name: 'Remove' }).click()
  await expect(toast('Removed subagent security-reviewer from Claude Code')).toBeVisible()
  expect([old, claudeFile('security-reviewer'), codexFile('security-reviewer')].map(existsSync)).toEqual([false, false, true])
})

test('asks before the last agent loses a subagent', async () => {
  await open()
  await row('architect').getByRole('button', { name: 'Remove architect from Claude Code…' }).click()
  await expect(page.getByRole('alertdialog')).toContainText('Claude Code will no longer have it.')
  await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel' }).click()
  expect(existsSync(claudeFile('architect'))).toBe(true)
})

// MXR-247: Codex reads only .toml files, so a rev.md in its folder must not make Claude Code's copy look like one of two.
test('does not count a file its agent ignores, and asks before the last working copy goes', async () => {
  const text = '---\nname: rev\ndescription: Reviews a change\n---\n\nReview it.\n'
  writeFileSync(claudeFile('rev'), text)
  writeFileSync(join(home.dir, '.codex', 'agents', 'rev.md'), text)
  writeFileSync(claudeFile('silent'), '---\nname: silent\n---\n\nHas no description.\n')
  await open()
  await expect(row('rev').getByRole('button', { name: 'Add rev to Codex' })).toBeVisible()
  await expect(row('silent')).toHaveCount(0)
  await expect(page.getByRole('list', { name: 'Could not be read' })).toContainText('~/.claude/agents/silent.md is ignored by Claude Code because it has no description, so this subagent is not shown.')
  await shot('ignored')
  await row('rev').getByRole('button', { name: 'Remove rev from Claude Code…' }).click()
  await expect(page.getByRole('alertdialog')).toContainText('Claude Code will no longer have it.')
  expect(existsSync(claudeFile('rev'))).toBe(true)
  await shot('ignored-asks')
})

test('offers no write on plugin and project subagents, and leaves the slot Winch does not read blank', async () => {
  await open()
  await row('code-explorer').click(NAME)
  await expect(panel('code-explorer')).toContainText('From the neon plugin')
  await expect(row('code-explorer').getByRole('img', { name: 'Codex: missing' })).toBeVisible()
  await expect(panel('code-explorer').getByRole('button', { name: /Add|Remove/ })).toHaveCount(0)
  await expect(row('code-explorer').getByRole('button')).toHaveCount(0)
  await row('migration-reviewer').click(NAME)
  await expect(panel('migration-reviewer')).toContainText('Project subagent')
  await expect(panel('migration-reviewer')).toContainText('Winch does not read its project folders')
  await expect(row('migration-reviewer').getByRole('img', { name: 'Codex: missing' })).toHaveCount(0)
  await expect(panel('migration-reviewer').getByRole('button', { name: /Add|Remove/ })).toHaveCount(0)
  await shot('project')
})

test('says why a copy is refused', async () => {
  writeFileSync(claudeFile('hollow'), '---\nname: hollow\ndescription: Has no instructions\n---\n')
  await open()
  await row('hollow').click(NAME)
  await panel('hollow').getByRole('button', { name: 'Add to Codex', exact: true }).click()
  await expect(toast('This subagent has no instructions, so nothing was added.')).toBeVisible()
  expect(existsSync(codexFile('hollow'))).toBe(false)
  await shot('refused')
})

test('says the Codex folder could not be read instead of calling its subagents missing', async () => {
  const locked = join(home.dir, '.codex', 'agents')
  chmodSync(locked, 0o000)
  try {
    await open()
    await expect(row('architect').getByRole('img', { name: 'Codex: not known, some of its files could not be read' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Missing in Codex: not known' })).toBeDisabled()
    await expect(page.getByRole('list', { name: 'Could not be read' })).toContainText('~/.codex/agents cannot be read, so its subagents cannot be shown.')
    await expect(row('architect').getByRole('button', { name: /Codex/ })).toHaveCount(0)
    await shot('unreadable')
  } finally {
    chmodSync(locked, 0o755)
  }
})

test('explains an empty page', async () => {
  for (const cli of ['.claude', '.codex']) rmSync(join(home.dir, cli, 'agents'), { recursive: true })
  rmSync(join(home.dir, '.claude', 'plugins', 'cache', 'neon', 'agents'), { recursive: true })
  rmSync(join(home.dir, 'work', 'spacevibe-bench', '.claude', 'agents'), { recursive: true })
  await open()
  await expect(page.locator('main h1')).toHaveText('No subagents yet')
  await shot('empty')
})

test('keeps the filter and the selection of Skills and Subagents apart', async () => {
  await open()
  await row('architect').click(NAME)
  await page.getByRole('textbox', { name: 'Filter subagents' }).fill('arch')
  await nav('Skills').click()
  await expect(page.getByRole('textbox', { name: 'Filter skills' })).toHaveValue('')
  await expect(page.getByRole('complementary')).toHaveCount(0)
  await expect(row('tdd')).toBeVisible()
})

test('fits the smallest window', async () => {
  await open()
  await page.setViewportSize({ width: 960, height: 600 })
  await shot('small-list')
  await row('test-writer').click(NAME)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(960)
  await shot('small')
})
