// The Rules page (RL1) in every state a person can meet.
import { expect, type Page } from '@playwright/test'
import { chmodSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { FixtureHome } from '../fixture'
import { addOddRules, editPermissions, globalSettings, LONG_RULE, projectSettings } from '../rules-home'
import type { PageStates } from './states'

const row = (page: Page, rule: string) => page.locator(`[role="option"][data-rule='${rule}']`).first()
const select = (rule: string) => async (page: Page) => {
  await row(page, rule).click()
  await expect(page.getByRole('complementary', { name: rule })).toBeVisible()
}
const openFile = (name: string) => async (page: Page) => {
  await page.getByRole('button', { name: `Capabilities of ${name}` }).click()
  await expect(page.getByRole('complementary', { name })).toBeVisible()
}
const openCell = (file: string, cell: string) => async (page: Page) => {
  await openFile(file)(page)
  await page.getByRole('complementary').getByRole('button', { name: new RegExp(`^${cell}`) }).click()
  await expect(page.getByRole('complementary')).toContainText('Result')
}
const addRule = (rule: string, verdict = 'Ask') => async (page: Page) => {
  await page.getByRole('button', { name: 'Add Rule' }).click()
  const dialog = page.getByRole('alertdialog')
  if (rule) await dialog.getByRole('textbox', { name: 'Rule' }).fill(rule)
  await dialog.getByRole('button', { name: verdict, exact: true }).click()
}
const codexConfig = (home: FixtureHome) => join(home.dir, '.codex', 'config.toml')

export const rulesStates: PageStates = {
  label: 'Rules',
  ready: async (page) => {
    await expect(page.locator('main h1')).toBeVisible()
    await expect(page.locator('main h1')).not.toHaveText('Reading rules…', { timeout: 20_000 })
  },
  moving: () => [],
  states: [
    { name: 'list', about: 'the list, nothing selected', mock: 'rules-b-closed.html' },
    { name: 'panel', about: 'a rule that allows a whole tool selected', mock: 'rules-b.html', go: select('Read(*)') },
    { name: 'file', about: 'the Global file selected, the choice for Read files open', mock: 'rules-b-file.html', go: openCell('Global', 'Read files') },
    { name: 'list-small', about: 'the list in the smallest window', size: [960, 600], mock: 'rules-b-closed.html' },
    { name: 'panel-small', about: 'the rule panel over the list in the smallest window', size: [960, 600], mock: 'rules-b.html', go: select('Read(*)') },
    { name: 'file-small', about: 'the file panel over the list in the smallest window', size: [960, 600], mock: 'rules-b-file.html', go: openCell('Global', 'Read files') },
    { name: 'list-wide', about: 'the list in a wide window', size: [1728, 1000] },
    { name: 'list-end', about: 'the end of the list: project files, one of them empty, and the Codex summary', go: (page) => page.getByRole('region', { name: 'Codex' }).scrollIntoViewIfNeeded() },
    { name: 'file-single-values', about: "a project's file whose capabilities have single values, the choice for Run commands open", go: openCell('spacevibe-academy · shared', 'Run commands') },
    { name: 'row-hover', about: 'the pointer on an Allow row', pointer: true, go: (page) => row(page, 'Bash(node:*)').hover({ position: { x: 300, y: 10 } }) },
    {
      name: 'focus-chip',
      about: 'keyboard focus on the Whole tool figure',
      go: async (page) => {
        await page.getByRole('button', { name: /^All rules/ }).focus()
        await page.keyboard.press('Tab')
      },
    },
    {
      name: 'focus-list',
      about: "keyboard focus on the Global file's rules, none selected yet",
      go: async (page) => {
        await page.getByRole('button', { name: 'Capabilities of Global' }).focus()
        await page.keyboard.press('Tab')
        await expect(page.getByRole('listbox', { name: 'Rules in Global' })).toBeFocused()
      },
    },
    { name: 'file-menu', about: 'the File menu open', go: (page) => page.getByRole('button', { name: 'File', exact: true }).click() },
    { name: 'open-filter', about: 'the Whole tool, no prompt filter', go: (page) => page.getByRole('button', { name: /^Whole tool/ }).click() },
    { name: 'no-match', about: 'a filter nothing matches', go: (page) => page.getByRole('textbox', { name: 'Filter rules' }).fill('zzz') },
    {
      name: 'remove-dialog',
      about: 'Remove… on a rule',
      go: async (page) => {
        await select('Read(*)')(page)
        await page.getByRole('button', { name: 'Remove…', exact: true }).click()
        await expect(page.getByRole('alertdialog')).toBeVisible()
      },
    },
    { name: 'add-dialog', about: 'Add Rule, nothing typed yet', go: addRule('') },
    {
      name: 'file-not-offered',
      about: 'Push and deploy, where setting it would drop a stricter rule',
      home: (home) => editPermissions(projectSettings(home, 'spacevibe-api'), (p) => Object.assign(p, { allow: ['Bash'], ask: [], deny: ['Bash(git push:*)', 'Bash(npm publish:*)'] })),
      go: openCell('spacevibe-api · shared', 'Push and deploy'),
    },
    {
      name: 'add-file-gone-dialog',
      about: 'Add Rule while the global file cannot be read: no file is chosen',
      home: (home) => writeFileSync(globalSettings(home), '{ broken'),
      go: addRule('Bash(rm:*)', 'Allow'),
    },
    {
      name: 'add-wide-dialog',
      about: 'Add Rule with a rule that allows a whole tool',
      go: async (page) => {
        await addRule('WebFetch', 'Allow')(page)
        await expect(page.getByRole('status').filter({ hasText: 'Whole tool, no prompt.' })).toBeVisible()
      },
    },
    {
      name: 'add-invalid-dialog',
      about: 'Add Rule with a text that is not a rule, in the smallest window',
      size: [960, 600],
      go: async (page) => {
        await addRule('git push')(page)
        await expect(page.getByText('That is not a valid rule.', { exact: false })).toBeVisible()
      },
    },
    {
      name: 'changed-toast',
      about: 'just after a verdict changed: the toast with Undo, the panel open',
      go: async (page) => {
        await select('Read(*)')(page)
        await page.getByRole('complementary').getByRole('button', { name: 'Ask', exact: true }).click()
        await expect(page.locator('[data-sonner-toast]')).toBeVisible()
      },
    },
    { name: 'odd', about: "a rule with a hidden credential, a very long one, an MCP tool's and one of no capability", home: addOddRules, go: (page) => row(page, 'NotebookEdit').scrollIntoViewIfNeeded() },
    { name: 'long', about: 'a very long rule selected', home: addOddRules, go: select(LONG_RULE) },
    {
      name: 'long-remove-dialog',
      about: 'Remove… on the very long rule',
      home: addOddRules,
      go: async (page) => {
        await select(LONG_RULE)(page)
        await page.getByRole('button', { name: 'Remove…', exact: true }).click()
        await expect(page.getByRole('alertdialog')).toBeVisible()
      },
    },
    {
      name: 'empty',
      about: 'no file has a rule, and Codex has no config.toml settings',
      home: (home) => {
        for (const file of [globalSettings(home), projectSettings(home, 'spacevibe-bench'), projectSettings(home, 'spacevibe-api'), projectSettings(home, 'spacevibe-academy'), projectSettings(home, 'spacevibe-academy', 'settings.local.json')]) writeFileSync(file, '{}')
        writeFileSync(codexConfig(home), '')
      },
    },
    {
      name: 'unreadable',
      about: "one project's file is broken, another's cannot be read, and neither can Codex's",
      home: (home) => {
        writeFileSync(projectSettings(home, 'spacevibe-bench'), '{ broken')
        chmodSync(projectSettings(home, 'spacevibe-api'), 0o000)
        chmodSync(codexConfig(home), 0o000)
      },
    },
    {
      name: 'codex-open',
      about: 'Codex runs with no sandbox and names a permission profile too',
      home: (home) => {
        writeFileSync(codexConfig(home), `default_permissions = "workspace"\n${readFileSync(codexConfig(home), 'utf8').replace('workspace-write"', 'danger-full-access"')}\n[permissions.workspace.filesystem]\n":project_roots" = "write"\n`)
        editPermissions(globalSettings(home), (p) => (p.allow = ['Read(*)']))
        for (const project of ['spacevibe-bench', 'spacevibe-api', 'spacevibe-academy']) writeFileSync(projectSettings(home, project), '{}')
      },
    },
    {
      name: 'codex-open-profile',
      about: 'a built-in permission profile runs Codex with no sandbox',
      home: (home) => {
        writeFileSync(codexConfig(home), 'approval_policy = "never"\ndefault_permissions = ":danger-full-access"\n')
        editPermissions(globalSettings(home), (p) => (p.allow = ['Read(*)']))
        for (const project of ['spacevibe-bench', 'spacevibe-api', 'spacevibe-academy']) writeFileSync(projectSettings(home, project), '{}')
      },
    },
    { name: 'reading', about: 'the core has not answered yet', core: '#!/bin/sh\nexec cat >/dev/null\n', open: false },
    { name: 'core-failed', about: 'the core cannot start', core: '#!/bin/sh\nexit 1\n', open: false, go: (page) => expect(page.getByRole('button', { name: 'Try Again' })).toBeVisible({ timeout: 30_000 }) },
  ],
}
