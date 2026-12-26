// What a crash of a test app does: it fails its test and stays off the screen and out of macOS's crash reports.
import { expect, test } from '@playwright/test'
import { existsSync, readdirSync, rmSync } from 'node:fs'
import { userInfo } from 'node:os'
import { join } from 'node:path'
import { makeFixtureHome, userDataDir } from '../fixture'
import { launchApp } from '../launch'

// Only macOS has this folder, and only once something has crashed there.
const REPORTS = join(userInfo().homedir, 'Library', 'Logs', 'DiagnosticReports')
const systemReports = () => (existsSync(REPORTS) ? readdirSync(REPORTS).filter((f) => f.startsWith('Electron-')) : [])

test('keeps its Chromium files in the synthetic home, and a crash fails the test without macOS', async () => {
  const before = systemReports()
  const home = makeFixtureHome()
  const app = await launchApp(home.env)
  expect(await app.evaluate(({ app }) => app.getPath('userData'))).toBe(userDataDir(home.dir))
  const closed = app.waitForEvent('close')
  await app.evaluate(() => void setTimeout(() => process.crash(), 50))
  await closed
  let message = ''
  try {
    home.remove()
  } catch (error) {
    message = (error as Error).message
  }
  expect(message).toMatch(/^The app crashed: .+\.dmp$/)
  for (const dump of message.slice('The app crashed: '.length).split(', ')) rmSync(dump)
  expect(existsSync(home.dir)).toBe(false)
  expect(systemReports()).toEqual(before)
})
