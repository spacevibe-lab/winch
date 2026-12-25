// The Settings page of the built app on a synthetic home (LB7): the changes it lists, that an Undo there reaches the disk,
// the two texts it copies, and Open at login against a stand-in for macOS.
import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { LoginItem } from '../../src/shared/login-item'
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

// Stands in for macOS from the main process on: `answers` says what it does with a request. A test app is not packaged, so
// without this it never asks macOS anything (login-item.test.ts).
const fakeMacOS = (state: LoginItem, answers: { on: LoginItem; off: LoginItem }) =>
  app.evaluate(({ ipcMain }, { state, answers }) => {
    const mac: { state: LoginItem; asked: boolean[] } = { state, asked: [] }
    Object.assign(globalThis, { mac })
    for (const channel of ['login-item:read', 'login-item:set']) ipcMain.removeHandler(channel)
    ipcMain.handle('login-item:read', () => ({ ok: true, result: mac.state }))
    ipcMain.handle('login-item:set', (_event, on: boolean) => {
      mac.asked.push(on)
      mac.state = answers[on ? 'on' : 'off']
      return { ok: true, result: mac.state }
    })
  }, { state, answers })
const asked = () => app.evaluate(() => (globalThis as unknown as { mac: { asked: boolean[] } }).mac.asked)
const loginSwitch = () => page.getByRole('switch', { name: 'Open at login' })
const comeBack = () => page.evaluate(() => window.dispatchEvent(new Event('focus')))

test('leaves open at login alone in an unpackaged run', async () => {
  await open()
  await expect(loginSwitch()).toBeDisabled()
  await expect(loginSwitch()).not.toBeChecked()
  await expect(page.getByText('Only the installed Mac app can open at login')).toBeVisible()
})

test('opens at login only once it is turned on, and follows macOS', async () => {
  await open()
  await fakeMacOS('off', { on: 'approval', off: 'off' })
  await comeBack()
  await expect(loginSwitch()).toBeEnabled()
  await expect(loginSwitch()).not.toBeChecked()
  expect(await asked()).toEqual([])
  await loginSwitch().click()
  await expect(loginSwitch()).toBeChecked()
  await expect(page.getByText('Waiting for macOS. Allow Winch in System Settings › General › Login Items')).toBeVisible()
  // Allowed in System Settings, then back in Winch.
  await fakeMacOS('on', { on: 'on', off: 'off' })
  await comeBack()
  await expect(page.getByText('Winch opens when you log in to this Mac')).toBeVisible()
  await loginSwitch().focus()
  await page.keyboard.press('Space')
  await expect(loginSwitch()).not.toBeChecked()
  await expect(page.getByText('Winch opens only when you open it')).toBeVisible()
  expect(await asked()).toEqual([false])
})

test('says so when macOS does not turn open at login on', async () => {
  await open()
  await fakeMacOS('off', { on: 'off', off: 'off' })
  await comeBack()
  await loginSwitch().click()
  await expect(page.getByText('macOS did not turn this on.')).toBeVisible()
  await expect(loginSwitch()).not.toBeChecked()
  await expect(loginSwitch()).toBeEnabled()
})

// What the Remove dialogs promise after the toast is gone.
test('gives back a removed hook after its file was edited, but not a removed rule', async () => {
  const file = join(home.dir, '.claude', 'settings.json')
  const edit = () => writeFileSync(file, `${readFileSync(file, 'utf8')}\n`)
  const confirm = () => page.getByRole('alertdialog').getByRole('button', { name: 'Remove', exact: true }).click()
  await open()
  await goTo('Hooks')
  await page.getByRole('option').filter({ hasText: 'load-context.sh' }).getByRole('button', { name: 'Remove load-context.sh from Claude Code…' }).click()
  await confirm()
  await expect(toast(/^Removed SessionStart hook/)).toBeVisible()
  expect(settingsFile()).not.toContain('load-context.sh')
  edit()
  await goTo('Settings')
  await change('Removed SessionStart hook').getByRole('button', { name: /^Undo/ }).focus() // a toast can lie over the button
  await page.keyboard.press('Enter')
  await expect(toast(/^Undone: Removed SessionStart hook/)).toBeVisible()
  expect(settingsFile()).toContain('load-context.sh')

  await goTo('Rules')
  await page.getByRole('option').filter({ hasText: 'Bash(git diff:*)' }).first().hover({ position: { x: 60, y: 20 } })
  await page.getByRole('button', { name: 'Remove Bash(git diff:*)…' }).first().click()
  await confirm()
  await expect(toast(/^Removed allow rule/)).toBeVisible()
  edit()
  const edited = settingsFile()
  await goTo('Settings')
  await change('Removed allow rule').getByRole('button', { name: /^Undo/ }).focus()
  await page.keyboard.press('Enter')
  await expect(toast(/^Not undone: Removed allow rule/)).toBeVisible()
  expect(settingsFile()).toBe(edited)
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
