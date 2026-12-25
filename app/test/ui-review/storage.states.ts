// The Storage page (LB7) in every state a person can meet. Its approved mock is a picture, so no state names a mock file.
import { expect, type Page } from '@playwright/test'
import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { editProcesses, noSessions } from '../activity-home'
import type { FixtureHome } from '../fixture'
import { addStorage, freeStorage, interruptMove } from '../storage-home'
import type { PageStates } from './states'

const tick = (page: Page, name: string) => page.getByRole('checkbox', { name, exact: true }).click()
const pickSome = async (page: Page) => {
  await page.getByRole('button', { name: /^Claude Code logs older than 90 days/ }).click()
  await tick(page, 'App and plugin catalogs of Codex')
}
const move = async (page: Page) => {
  await pickSome(page)
  await page.getByRole('button', { name: /^Move .* to Trash$/ }).click()
  await expect(page.locator('[data-sonner-toast]')).toBeVisible()
}
const metric = (name: RegExp) => (page: Page) => page.getByRole('group', { name: 'Summary' }).getByRole('button', { name }).click()
// Codex runs with no session of its own, so its logs are free and its caches are not.
const codexRuns = (home: FixtureHome) => {
  freeStorage(home)
  editProcesses(home, (list) => Object.assign(list, { others: { codex: [53001] } }))
}

export const storageStates: PageStates = {
  label: 'Storage',
  ready: async (page) => {
    await expect(page.locator('main h1')).toHaveText('Storage', { timeout: 20_000 })
  },
  moving: () => [],
  states: [
    { name: 'free', about: 'nothing is in use and nothing is ticked', home: freeStorage },
    { name: 'picked', about: 'an age and a cache ticked', home: freeStorage, go: pickSome },
    { name: 'locked', about: 'both agents have open sessions', home: addStorage },
    { name: 'some-locked', about: 'Codex runs with no session, so only its caches are in use', home: codexRuns, go: pickSomeLogs },
    { name: 'filter-logs', about: 'the Session logs figure chosen', home: freeStorage, go: metric(/^Session logs/) },
    { name: 'filter-used', about: 'the In use figure chosen', home: codexRuns, go: metric(/^In use/) },
    { name: 'picked-small', about: 'the smallest window', size: [960, 600], home: freeStorage, go: pickSome },
    { name: 'locked-small', about: 'the locked page in the smallest window', size: [960, 600], home: addStorage },
    { name: 'picked-wide', about: 'a wide window', size: [1728, 1000], home: freeStorage, go: pickSome },
    { name: 'row-hover', about: 'the pointer on a cache row', pointer: true, home: freeStorage, go: (page) => page.getByText('Debug logs').hover() },
    { name: 'lock-hover', about: 'the pointer on a lock', pointer: true, home: addStorage, go: (page) => page.getByRole('img', { name: /^Locked/ }).first().hover() },
    { name: 'focus-age', about: 'keyboard focus on an age', home: freeStorage, go: async (page) => {
      await page.getByRole('checkbox', { name: 'Session logs of Claude Code' }).focus()
      await page.keyboard.press('Tab')
    } },
    { name: 'moved-toast', about: 'just after a move', home: freeStorage, go: move },
    { name: 'interrupted', about: 'a move was cut short and its file waits', home: (home) => void interruptMove(home) },
    { name: 'interrupted-small', about: 'the same in the smallest window', size: [960, 600], home: (home) => void interruptMove(home) },
    { name: 'unreadable', about: 'the logs folder of Codex cannot be read', home: (home) => {
      freeStorage(home)
      // A file in the folder's place fails to list for every user, and the home can still be removed.
      rmSync(join(home.dir, '.codex', 'sessions'), { recursive: true })
      writeFileSync(join(home.dir, '.codex', 'sessions'), '')
    } },
    { name: 'empty', about: 'nothing old and no cache', home: noSessions },
    { name: 'no-logs', about: 'caches only', home: (home) => {
      freeStorage(home)
      for (const dir of ['.claude/projects', '.codex/sessions']) rmSync(join(home.dir, dir), { recursive: true })
    } },
    { name: 'reading', about: 'the core has not answered yet', core: '#!/bin/sh\nexec cat >/dev/null\n', open: false },
    { name: 'core-failed', about: 'the core cannot start', core: '#!/bin/sh\nexit 1\n', open: false, go: (page) => expect(page.getByRole('button', { name: 'Try Again' })).toBeVisible({ timeout: 30_000 }) },
  ],
}

async function pickSomeLogs(page: Page): Promise<void> {
  await tick(page, 'Session logs of Codex')
}
