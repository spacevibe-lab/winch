// The Settings page of the built app on a synthetic home (LB7): the changes it lists, that an Undo there reaches the disk,
// and the two texts it copies.
import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { makeFixtureHome, type FixtureHome } from '../fixture'
import { launchApp } from '../launch'
import { addChanges, addReading } from '../settings-home'

let home: FixtureHome
let app: ElectronApplication
let page: Page

const change = (text: string) => page.getByRole('region', { name: 'Changes' }).getByRole('listitem').filter({ hasText: text })
const toast = (text: string | RegExp) => page.locator('[data-sonner-toast]').filter({ hasText: text })
const goTo = (label: string) => page.locator('[data-slot="sidebar-menu-button"]').filter({ has: page.getByText(label, { exact: true }) }).click()
const settingsFile = () => readFileSync(join(home.dir, '.claude', 'settings.json'), 'utf8')

async function open() {
  app = await launchApp(home.env)
  page = await app.firstWindow()
  await page.setViewportSize({ width: 1280, height: 1024 })
  await goTo('Settings')
  await expect(page.locator('main h1')).toHaveText('Settings')
}

test.beforeEach(() => {
  home = makeFixtureHome()
})
test.afterEach(async () => {
  await app.close()
  home.remove()
})

test('undoes a change from the list, by pointer and by keyboard', async () => {
  const before = settingsFile()
  addReading(home)
  expect(settingsFile()).not.toBe(before)
  await open()
  const row = change('Enabled Claude limit capture')
  const undo = row.getByRole('button', { name: /^Undo/ })
  await expect(undo).toHaveCSS('opacity', '0')
  await undo.focus()
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Tab')
  await expect(undo).toHaveCSS('opacity', '1')
  await page.keyboard.press('Enter')
  await expect(toast(/^Undone: Enabled Claude limit capture/)).toBeVisible()
  await expect(row).toContainText('Undone')
  await expect(row.getByRole('button', { name: /^Undo/ })).toHaveCount(0)
  expect(settingsFile()).toBe(before)
})

test('says why a change cannot be undone, and keeps the offer', async () => {
  addReading(home)
  const file = join(home.dir, '.claude', 'settings.json')
  const edited = `${readFileSync(file, 'utf8')}\n`
  writeFileSync(file, edited)
  await open()
  const row = change('Enabled Claude limit capture')
  await row.hover()
  await row.getByRole('button', { name: /^Undo/ }).click()
  await expect(toast(/^Not undone: Enabled Claude limit capture/)).toBeVisible()
  await expect(row.getByRole('button', { name: /^Undo/ })).toBeEnabled()
  expect(readFileSync(file, 'utf8')).toBe(edited)
})

test('lists the first ten changes and the rest on demand', async () => {
  addChanges(home, 14)
  await open()
  const items = page.getByRole('region', { name: 'Changes' }).getByRole('listitem')
  await expect(items).toHaveCount(10)
  await expect(items.nth(1)).toContainText('Undone')
  await page.getByRole('button', { name: 'Show All 14' }).click()
  await expect(items).toHaveCount(14)
  await page.getByRole('button', { name: 'Show Fewer' }).click()
  await expect(items).toHaveCount(10)
})

test('never shows a journal it cannot read as empty', async () => {
  writeFileSync(join(home.dir, '.spacevibe', 'journal.json'), '{broken')
  await open()
  await expect(page.getByRole('region', { name: 'Changes' }).getByRole('button', { name: 'Try Again' })).toBeVisible()
  await expect(page.getByText('No changes yet')).toHaveCount(0)
})

test('copies a remove command that works', async () => {
  const before = settingsFile()
  addReading(home)
  await open()
  await expect(page.getByText(/^Last reading/)).toBeVisible()
  // The machine's clipboard stays the person's own: the copy event is sent by hand and its text kept.
  await page.evaluate(() => {
    document.execCommand = () => {
      const clipboardData = new DataTransfer()
      document.dispatchEvent(new ClipboardEvent('copy', { clipboardData }))
      ;(window as unknown as { copied: string }).copied = clipboardData.getData('text/plain')
      return true
    }
  })
  await page.getByRole('button', { name: 'Copy Remove Command' }).click()
  await expect(toast(/^Copied\. Run it in a terminal/)).toBeVisible()
  const command = await page.evaluate(() => (window as unknown as { copied: string }).copied)
  expect(command).toBe(`'${join(home.dir, '.spacevibe', 'bin', 'winch')}' statusline uninstall`)
  execFileSync('/bin/sh', ['-c', command], { env: home.env, stdio: 'ignore' })
  expect(JSON.parse(settingsFile())).toEqual(JSON.parse(before))
})

test('undoes from the list what a toast still offers, and closes that toast', async () => {
  await open()
  await goTo('Skills')
  await page.getByRole('option').filter({ hasText: 'explain' }).first().getByRole('button', { name: 'Remove explain from Claude Code' }).click()
  const offer = toast(/^Removed/)
  await expect(offer).toBeVisible()
  await goTo('Settings')
  const row = change('Removed').first()
  await row.hover()
  await row.getByRole('button', { name: /^Undo/ }).click()
  await expect(toast(/^Undone: Removed/)).toBeVisible()
  await expect(offer.filter({ hasNotText: 'Undone' })).toHaveCount(0)
})

test('asks before it takes away a skill that was added', async () => {
  const added = join(home.dir, '.codex', 'skills', 'tdd')
  await open()
  await goTo('Skills')
  await page.getByRole('option').filter({ hasText: 'tdd' }).first().getByRole('button', { name: /to Codex$/ }).click()
  await expect(toast(/^Added skill/)).toBeVisible()
  expect(existsSync(added)).toBe(true)
  await goTo('Settings')
  const undo = change('Added skill').first().getByRole('button', { name: /^Undo/ })
  await undo.focus()
  await page.keyboard.press('Enter')
  await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel' }).click()
  expect(existsSync(added)).toBe(true)
  await undo.focus()
  await page.keyboard.press('Enter')
  await page.getByRole('alertdialog').getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(toast(/^Undone: Added skill/)).toBeVisible()
  expect(existsSync(added)).toBe(false)
})
