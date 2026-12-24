// Starts the built app (out/) under Playwright's Electron driver, headless, with the given environment.
import { _electron as electron, type ElectronApplication } from '@playwright/test'
import { join } from 'node:path'
import { coreBinary } from './fixture'

export function launchApp(env: NodeJS.ProcessEnv, { core = coreBinary() } = {}): Promise<ElectronApplication> {
  return electron.launch({
    args: [join(__dirname, '..', 'out', 'main', 'index.js')],
    env: { ...env, SPACEVIBE_CORE_BINARY: core, WINCH_HEADLESS: '1' },
  })
}
