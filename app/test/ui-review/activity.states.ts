// The Activity page (LB7) in every state a person can meet. Its approved mock is a picture, so no state names a mock file.
import { expect, type Page } from '@playwright/test'
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { addOddActivity, makeStoppable, noSessions, ODD_TITLE } from '../activity-home'
import type { FixtureHome } from '../fixture'
import type { PageStates } from './states'

const RUNNING = 'Fix leaderboard rank tie'
const row = (page: Page, text: string) => page.getByRole('option').filter({ hasText: text }).first()
const failures = (page: Page) => page.getByRole('button', { name: /^Failures \d/ }).click()
const select = (text: string) => async (page: Page) => {
  await row(page, text).click()
  await expect(page.getByRole('complementary')).toBeVisible()
}
const failure = (text: string) => async (page: Page) => {
  await failures(page)
  await select(text)(page)
}
const askStop = async (page: Page) => {
  await select(RUNNING)(page)
  await page.getByRole('complementary').getByRole('button', { name: 'Stop…' }).click()
  await expect(page.getByRole('alertdialog')).toBeVisible()
}
const noLogs = (home: FixtureHome) => {
  noSessions(home)
  for (const dir of [join('.claude', 'projects'), join('.codex', 'sessions')]) rmSync(join(home.dir, dir), { recursive: true, force: true })
}

export const activityStates: PageStates = {
  label: 'Activity',
  ready: async (page) => {
    await expect(page.locator('main h1')).toHaveText('Activity', { timeout: 20_000 })
  },
  moving: () => [],
  states: [
    { name: 'sessions', about: 'the open sessions, nothing selected' },
    { name: 'session', about: 'a running session selected', go: select(RUNNING) },
    { name: 'waiting', about: 'the waiting session selected', go: select('spacevibe-academy') },
    { name: 'unmeasurable', about: 'a session the log says nothing about selected', go: select('Add /v1/leaderboard cache header') },
    { name: 'failures', about: 'the failures, nothing selected', go: failures },
    { name: 'failure', about: 'a failed command selected', go: failure('curl -s') },
    { name: 'failure-hook', about: 'a failed hook selected', go: failure('block-env-edit.sh') },
    { name: 'sessions-small', about: 'the sessions in the smallest window', size: [960, 600] },
    { name: 'session-small', about: 'the session panel over the list in the smallest window', size: [960, 600], go: select(RUNNING) },
    { name: 'failures-small', about: 'the failures in the smallest window', size: [960, 600], go: failures },
    { name: 'sessions-wide', about: 'the sessions in a wide window', size: [1728, 1000] },
    { name: 'row-hover', about: 'the pointer on the Stop icon of a row', pointer: true, go: async (page) => {
      await row(page, RUNNING).hover()
      await row(page, RUNNING).getByRole('button').hover()
    } },
    { name: 'failure-hover', about: 'the pointer on the state of a failed hook', pointer: true, go: async (page) => {
      await failures(page)
      await row(page, 'block-env-edit.sh').getByText('n/a').hover()
    } },
    { name: 'focus-list', about: 'keyboard focus on the list, nothing selected yet', go: async (page) => {
      await page.getByRole('button', { name: 'Project', exact: true }).focus()
      await page.keyboard.press('Tab')
      await expect(page.getByRole('listbox', { name: 'Sessions' })).toBeFocused()
    } },
    { name: 'project-menu', about: 'the Project menu open', go: (page) => page.getByRole('button', { name: 'Project', exact: true }).click() },
    { name: 'no-match', about: 'a filter nothing matches', go: (page) => page.getByRole('textbox', { name: 'Filter sessions' }).fill('zzz') },
    { name: 'stop-dialog', about: 'Stop… on a running session', go: askStop },
    { name: 'stopped-toast', about: 'just after a session was stopped', home: (home) => makeStoppable(home), go: async (page) => {
      await askStop(page)
      await page.getByRole('alertdialog').getByRole('button', { name: 'Stop', exact: true }).click()
      await expect(page.locator('[data-sonner-toast]')).toBeVisible()
    } },
    { name: 'refused-toast', about: 'just after the core refused to stop a session', go: async (page) => {
      await askStop(page)
      await page.getByRole('alertdialog').getByRole('button', { name: 'Stop', exact: true }).click()
      await expect(page.locator('[data-sonner-toast]')).toBeVisible()
    } },
    { name: 'odd', about: 'a very long title, project and tool target', home: addOddActivity, go: select(ODD_TITLE) },
    { name: 'odd-failure', about: 'a failed command that was cut and holds a hidden credential', home: addOddActivity, go: failure('curl -H') },
    { name: 'copied-masked', about: 'just after a command with a hidden credential was copied', home: addOddActivity, go: async (page) => {
      await failure('curl -H')(page)
      await page.getByRole('button', { name: 'Copy Command' }).click()
      await expect(page.locator('[data-sonner-toast]')).toBeVisible()
    } },
    { name: 'empty', about: 'no session is open', home: noLogs },
    { name: 'empty-failures', about: 'nothing has failed', home: noLogs, go: failures },
    { name: 'reading', about: 'the core has not answered yet', core: '#!/bin/sh\nexec cat >/dev/null\n', open: false },
    { name: 'core-failed', about: 'the core cannot start', core: '#!/bin/sh\nexit 1\n', open: false, go: (page) => expect(page.getByRole('button', { name: 'Try Again' })).toBeVisible({ timeout: 30_000 }) },
  ],
}
