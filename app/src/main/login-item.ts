// Open at login. macOS keeps the list of login items (System Settings › General › Login Items) and is the only place that
// holds this setting: Winch stores no copy, so what it shows is what macOS will do. Off until the person turns it on.
import type { App } from 'electron'
import type { LoginItem } from '../shared/login-item'

export type LoginItemApp = Pick<App, 'isPackaged' | 'getLoginItemSettings' | 'setLoginItemSettings'>

// An unpackaged run is Electron itself: asking for it would put "Electron" on the person's list, so macOS is never asked.
const canOpen = (app: LoginItemApp, platform: NodeJS.Platform) => app.isPackaged && platform === 'darwin'

export function readLoginItem(app: LoginItemApp, platform = process.platform): LoginItem {
  if (!canOpen(app, platform)) return 'unavailable'
  // `not-found` is also what macOS can answer for an app that was never on the list, so it is an ordinary "off".
  const { status } = app.getLoginItemSettings()
  return status === 'enabled' ? 'on' : status === 'requires-approval' ? 'approval' : 'off'
}

// macOS can refuse without an error (an app that is not signed, for one), so the answer is what it says afterwards.
export function setLoginItem(app: LoginItemApp, on: boolean, platform = process.platform): LoginItem {
  if (!canOpen(app, platform)) return 'unavailable'
  app.setLoginItemSettings({ openAtLogin: on })
  return readLoginItem(app, platform)
}
