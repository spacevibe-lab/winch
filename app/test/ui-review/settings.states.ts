// The Settings page (LB7) in every state a person can meet. Its approved mock is a picture, so no state names a mock file.
import { expect, type Page } from '@playwright/test'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { FixtureHome } from '../fixture'
import { addChanges, addReading } from '../settings-home'
import type { PageStates } from './states'

const full = (home: FixtureHome) => {
  addReading(home)
  addChanges(home, 38)
}
const row = (page: Page) => page.getByRole('listitem').filter({ hasText: 'Moved 412 files' }).first()

export const settingsStates: PageStates = {
  label: 'Settings',
  ready: async (page) => {
    await expect(page.locator('main h1')).toHaveText('Settings', { timeout: 20_000 })
    await expect(page.getByText('Reading…')).toHaveCount(0)
  },
  moving: () => [],
  states: [
    { name: 'full', about: 'changes and a status-line reading', home: full },
    { name: 'all', about: 'every change listed', home: full, go: (page) => page.getByRole('button', { name: /^Show All/ }).click() },
    { name: 'full-small', about: 'the smallest window', size: [960, 600], home: full },
    { name: 'full-wide', about: 'a wide window', size: [1728, 1000], home: full },
    { name: 'row-hover', about: 'the pointer on a change', pointer: true, home: full, go: (page) => row(page).hover() },
    { name: 'focus-undo', about: 'keyboard focus on an Undo', home: full, go: async (page) => {
      await page.getByRole('button', { name: /^Show All/ }).focus()
      await page.keyboard.press('Tab')
    } },
    { name: 'undo-dialog', about: 'the question before something added is undone', home: full, go: async (page) => {
      const added = page.getByRole('listitem').filter({ hasText: 'Added skill' }).first()
      await added.hover()
      await added.getByRole('button', { name: /^Undo/ }).click()
      await expect(page.getByRole('alertdialog')).toBeVisible()
    } },
    { name: 'refused-toast', about: 'just after an Undo was refused', home: (home) => {
      addReading(home)
      writeFileSync(join(home.dir, '.claude', 'settings.json'), '{}')
    }, go: async (page) => {
      await page.getByRole('listitem').first().hover()
      await page.getByRole('button', { name: /^Undo/ }).first().click()
      await page.getByRole('alertdialog').getByRole('button', { name: 'Undo', exact: true }).click()
      await expect(page.locator('[data-sonner-toast]')).toBeVisible()
    } },
    { name: 'empty', about: 'nothing changed yet and no reading' },
    { name: 'broken', about: 'the journal cannot be read', home: (home) => writeFileSync(join(home.dir, '.spacevibe', 'journal.json'), '{broken') },
    { name: 'core-failed', about: 'the core cannot start', core: '#!/bin/sh\nexit 1\n', open: false, go: (page) => expect(page.getByRole('button', { name: 'Try Again' })).toBeVisible({ timeout: 30_000 }) },
  ],
}
