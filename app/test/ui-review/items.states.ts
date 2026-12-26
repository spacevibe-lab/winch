// The Skills and the Subagents page, which are one shared page (SA2), in every state a person can meet.
import { expect, type Page } from '@playwright/test'
import { chmodSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fiveAgentsItems } from '../five-agents-items'
import type { FixtureHome } from '../fixture'
import type { PageStates, State } from './states'

const NAME = { position: { x: 40, y: 20 } } // the row's name: its middle can be a logo, which is a switch
const row = (page: Page, name: string) => page.locator(`[role="option"][data-name="${name}"]`)
const select = (name: string) => async (page: Page) => {
  await row(page, name).click(NAME)
  await expect(page.getByRole('complementary', { name })).toBeVisible()
}
const metric = (name: RegExp) => (page: Page) => page.getByRole('group', { name: 'Summary' }).getByRole('button', { name }).click()
const removeDialog = (name: string) => async (page: Page) => {
  await select(name)(page)
  await page.getByRole('button', { name: 'Remove…', exact: true }).click()
  await expect(page.getByRole('alertdialog')).toBeVisible()
}

const LONG = 'review-every-changed-file-against-the-shared-team-policy-before-it-is-merged'
const LONG_TEXT = 'Reads every file a change touches, compares it with the policy of the whole team and lists what is missing, one line per file, with the rule it breaks and a link to that rule in the handbook'

type Kind = 'skills' | 'agents'
function write(home: FixtureHome, kind: Kind, name: string, description: string) {
  const dir = join(home.dir, '.claude', kind, ...(kind === 'skills' ? [name] : []))
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, kind === 'skills' ? 'SKILL.md' : `${name}.md`), `---\nname: ${name}\ndescription: ${description}\n---\n\nSynthetic.\n`)
}

function states(kind: Kind, on: { noun: string; missing: string; both: string; readOnly: string }): State[] {
  const filter = `Filter ${on.noun}s`
  const long = (home: FixtureHome) => write(home, kind, LONG, LONG_TEXT)
  return [
    { name: 'list', about: 'the list, nothing selected' },
    { name: 'panel', about: `a ${on.noun} Codex lacks selected: Add is offered`, go: select(on.missing) },
    { name: 'panel-both', about: `a ${on.noun} both agents have selected`, go: select(on.both) },
    { name: 'panel-read-only', about: `a read-only ${on.noun} selected: no Add, no Remove`, go: select(on.readOnly) },
    { name: 'list-small', about: 'the list in the smallest window', size: [960, 600] },
    { name: 'panel-small', about: 'the panel over the list in the smallest window', size: [960, 600], go: select(on.missing) },
    { name: 'list-wide', about: 'the list in a wide window', size: [1728, 1000] },
    { name: 'five-agents', about: 'five agents in the one column, their logos overlapping', core: fiveAgentsItems() },
    { name: 'five-agents-hover', about: 'the pointer on a row of five agents: the logos come apart', pointer: true, core: fiveAgentsItems(), go: (page) => row(page, on.missing).hover({ position: { x: 300, y: 10 } }) },
    { name: 'five-agents-small', about: 'the same in the smallest window', size: [960, 600], core: fiveAgentsItems() },
    { name: 'missing', about: 'the Missing in Codex figure clicked', go: metric(/^Missing in Codex/) },
    { name: 'never-ran', about: 'the Never ran figure clicked', go: metric(/^Never ran/) },
    { name: 'row-hover', about: 'the pointer on a row', pointer: true, go: (page) => row(page, on.missing).hover({ position: { x: 300, y: 10 } }) },
    {
      name: 'add-hover',
      about: 'the pointer on the logo of an agent that lacks it',
      pointer: true,
      go: async (page) => {
        await row(page, on.missing).getByRole('button', { name: /^Add/ }).hover()
        await expect(page.getByText(/^Add to Codex/)).toBeVisible()
      },
    },
    {
      name: 'focus-list',
      about: 'keyboard focus on the list, no row selected yet',
      go: async (page) => {
        await page.getByRole('button', { name: 'Sort by Last used' }).focus()
        await page.keyboard.press('Tab')
        await expect(page.getByRole('listbox')).toBeFocused()
      },
    },
    {
      name: 'where-menu',
      about: 'the Where menu open',
      go: async (page) => {
        await page.getByRole('button', { name: 'Where', exact: true }).click()
        await expect(page.getByRole('menuitem', { name: 'Anywhere' })).toBeVisible()
      },
    },
    { name: 'no-match', about: 'a filter nothing matches', go: (page) => page.getByRole('textbox', { name: filter }).fill('zzz') },
    { name: 'remove-dialog', about: `Remove… on a ${on.noun} both agents have`, go: removeDialog(on.both) },
    {
      name: 'added-toast',
      about: `just after a ${on.noun} was added to Codex: the toast with Undo, a panel open`,
      go: async (page) => {
        await select(on.missing)(page)
        await page.getByRole('complementary').getByRole('button', { name: 'Add to Codex', exact: true }).click()
        await expect(page.locator('[data-sonner-toast]')).toBeVisible()
      },
    },
    { name: 'long', about: 'a very long name and description, selected', home: long, go: select(LONG) },
    { name: 'long-small', about: 'the same long name in the smallest window, nothing selected', size: [960, 600], home: long, go: (page) => row(page, LONG).scrollIntoViewIfNeeded() },
    {
      name: 'empty',
      about: `no agent has a ${on.noun}`,
      home: (home) => {
        for (const dir of [`.claude/${kind}`, `.codex/${kind}`, '.agents/skills', '.claude/plugins', `work/spacevibe-bench/.claude/${kind}`]) rmSync(join(home.dir, dir), { recursive: true, force: true })
      },
    },
    {
      name: 'unreadable',
      about: "Codex's folder cannot be read",
      home: (home) => {
        const locked = join(home.dir, '.codex', kind)
        chmodSync(locked, 0o000)
        return () => chmodSync(locked, 0o755) // a locked folder cannot be removed
      },
    },
  ]
}

const page = (label: string, own: State[]): PageStates => ({
  label,
  ready: async (p) => {
    await expect(p.locator('main h1')).toBeVisible()
    await expect(p.locator('main')).not.toContainText('Scanning', { timeout: 20_000 })
  },
  moving: (p) => [p.getByText(/^Usage from logs since/), p.getByText(/^Sessions since/)],
  states: own,
})

export const skillsStates = page('Skills', states('skills', { noun: 'skill', missing: 'diagnosing-bugs', both: 'impeccable', readOnly: 'neon-postgres' }))
export const subagentsStates = page('Subagents', states('agents', { noun: 'subagent', missing: 'react-reviewer', both: 'security-reviewer', readOnly: 'migration-reviewer' }))
