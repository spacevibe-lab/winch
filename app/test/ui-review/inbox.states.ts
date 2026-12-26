// The Inbox (LB7) in every state a person can meet. Its approved mock is a picture, so no state names a mock file.
import { expect, type Page } from '@playwright/test'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { FixtureHome } from '../fixture'
import { addFindings, addRepeatedHooks, clearHome, REPEATED } from '../inbox-home'
import { writeEdgeLimits } from '../limits-home'
import type { PageStates } from './states'

const row = (page: Page, text: string) => page.getByRole('main').getByRole('listitem').filter({ hasText: text }).first()
const keep = async (page: Page) => {
  await row(page, 'Skills missing in Codex').hover()
  await page.getByRole('button', { name: 'Keep Skills missing in Codex' }).click()
  await expect(page.getByRole('button', { name: 'Kept 1' })).toBeVisible()
}
const manyHooks = (home: FixtureHome) => {
  addFindings(home)
  addRepeatedHooks(home, 57)
}
const openScript = (page: Page) => page.getByRole('button', { name: REPEATED, exact: true }).click()

export const inboxStates: PageStates = {
  label: 'Inbox',
  ready: async (page) => {
    await expect(page.locator('main h1')).toHaveText('Inbox', { timeout: 20_000 })
    await expect(page.getByText(/^From your agents' files and logs/)).toBeVisible({ timeout: 20_000 })
  },
  moving: () => [],
  states: [
    { name: 'inbox', about: 'every kind of finding', home: addFindings },
    { name: 'inbox-tall', about: 'every kind of finding in a tall window', size: [1440, 1290], home: addFindings },
    { name: 'inbox-small', about: 'the smallest window', size: [960, 600], home: addFindings },
    { name: 'inbox-wide', about: 'a wide window', size: [1728, 1000], home: addFindings },
    { name: 'filtered', about: 'only Control', home: addFindings, go: (page) => page.getByRole('button', { name: /^Control: / }).click() },
    { name: 'row-hover', about: 'the pointer on the Keep icon of a hook with no script', home: addFindings, pointer: true, go: async (page) => {
      await row(page, 'its script is missing').hover()
      await row(page, 'its script is missing').getByRole('button', { name: /^Keep / }).hover()
    } },
    { name: 'focus-row', about: 'keyboard focus on a row', home: addFindings, go: async (page) => {
      await page.getByRole('button', { name: /^Clean up: / }).focus()
      await page.keyboard.press('Tab')
    } },
    { name: 'remove', about: 'the dialog that removes a hook', home: addFindings, go: async (page) => {
      await row(page, 'its script is missing').hover()
      await row(page, 'its script is missing').getByRole('button', { name: /^Remove / }).click()
      await expect(page.getByRole('alertdialog')).toBeVisible()
    } },
    { name: 'script', about: 'one missing script that 232 hooks call', home: manyHooks },
    { name: 'script-open', about: 'the same row opened', home: manyHooks, go: openScript },
    { name: 'script-small', about: 'the same row opened in the smallest window', size: [960, 600], home: manyHooks, go: openScript },
    { name: 'script-remove', about: 'the dialog that removes the hooks of one missing script', home: manyHooks, go: async (page) => {
      await row(page, REPEATED).hover()
      await page.getByRole('button', { name: `Remove ${REPEATED}…` }).click()
      await expect(page.getByRole('alertdialog')).toBeVisible()
    } },
    { name: 'keep-toast', about: 'a finding was just kept', home: addFindings, go: keep },
    { name: 'kept', about: 'the kept findings', home: addFindings, go: async (page) => {
      await keep(page)
      await page.getByRole('button', { name: 'Kept 1' }).click()
    } },
    { name: 'kept-empty', about: 'nothing is kept', home: addFindings, go: (page) => page.getByRole('button', { name: 'Kept', exact: true }).click() },
    { name: 'limits', about: 'a limit that is nearly used up and one that is over', home: writeEdgeLimits },
    { name: 'clear', about: 'nothing needs a decision', home: clearHome },
    { name: 'unreadable', about: 'the settings file with the hooks and rules cannot be read', home: (home) => writeFileSync(join(home.dir, '.claude', 'settings.json'), '{broken') },
    { name: 'keep-list-broken', about: 'the Keep list cannot be read', home: (home) => writeFileSync(join(home.dir, '.spacevibe', 'kept-findings.json'), '{broken') },
    { name: 'reading', about: 'the core has not answered yet', core: '#!/bin/sh\nexec cat >/dev/null\n', open: false },
    { name: 'core-failed', about: 'the core cannot start', core: '#!/bin/sh\nexit 1\n', open: false, go: (page) => expect(page.getByRole('button', { name: 'Try Again' })).toBeVisible({ timeout: 30_000 }) },
  ],
}
