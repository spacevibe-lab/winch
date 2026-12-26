// Starts the built app (out/) under Playwright's Electron driver, headless, with the given environment.
import { _electron as electron, type ElectronApplication } from '@playwright/test'
import { userInfo } from 'node:os'
import { join } from 'node:path'
import { coreBinary, userDataDir } from './fixture'

// The synthetic environment has no display; on Linux a window needs one, and under xvfb-run also the key to it.
const display = (): NodeJS.ProcessEnv =>
  process.platform !== 'linux' ? {} : Object.fromEntries(['DISPLAY', 'XAUTHORITY'].flatMap((key) => (process.env[key] ? [[key, process.env[key]]] : [])))

export function launchApp(env: NodeJS.ProcessEnv, { core = coreBinary() } = {}): Promise<ElectronApplication> {
  if (!env.HOME || env.HOME === userInfo().homedir) throw new Error('refusing: a test app needs a synthetic HOME')
  return electron.launch({
    args: [
      '-r',
      join(__dirname, 'headless.cjs'),
      join(__dirname, '..', 'out', 'main', 'index.js'),
      // For this process only: after a crash macOS would otherwise ask the next start whether to reopen its windows, and
      // that start waits for the answer.
      '-ApplePersistenceIgnoreState',
      'YES',
    ],
    env: { ...display(), ...env, SPACEVIBE_CORE_BINARY: core, WINCH_HEADLESS: '1', WINCH_USER_DATA: userDataDir(env.HOME) },
  })
}
