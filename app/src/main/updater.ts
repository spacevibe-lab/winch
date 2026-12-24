// The Electron side of updates (EL-R7): the feed, the questions, the settings file and the menu.
// The decisions are in updates.ts.
import { accessSync, constants, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, autoUpdater, BrowserWindow, dialog, Menu, net, session, type MessageBoxOptions } from 'electron'
import { newerRelease, parseSettings, Updates, type UpdateFailure, type UpdateFeed, type UpdatePhase, type UpdatePrompts, type UpdateStore } from './updates'

const FIRST_TICK = 15_000
const TICK = 60 * 60 * 1000

// The address of the feed, which `build-app.sh --release` alone writes into the app's package.json, so no other build can
// ask GitHub for anything.
function feedUrl(): string | null {
  if (!app.isPackaged || process.platform !== 'darwin') return null
  const { updateFeed } = JSON.parse(readFileSync(join(app.getAppPath(), 'package.json'), 'utf8')) as { updateFeed?: unknown }
  return typeof updateFeed === 'string' && updateFeed.startsWith('https://') ? updateFeed : null
}

/** Reads the feed. It sends no cookie and keeps none: GitHub's would be a lasting id of this copy (S-R5). */
export async function fetchLatest(url: string): Promise<string | null> {
  const response = await session.fromPartition('updates', { cache: false }).fetch(url, {
    credentials: 'omit',
    cache: 'no-store',
    headers: { 'User-Agent': 'Winch' },
    signal: AbortSignal.timeout(30_000),
  })
  if (!response.ok) throw new Error(`The update feed answered ${response.status}.`)
  return newerRelease(await response.json(), app.getVersion())
}

// Electron's own updater (Squirrel) downloads as soon as it finds a version, so it is started only by the click; the check
// before that is a plain read. Squirrel compares the file with the feed's sha256 and the app with this copy's signature.
function createFeed(url: string): UpdateFeed {
  autoUpdater.on('error', () => {}) // an "error" nobody listens to would crash the main process
  autoUpdater.setFeedURL({ url, serverType: 'json' })
  return {
    check: () => fetchLatest(url),
    download: () =>
      new Promise((resolve, reject) => {
        const stop = () => autoUpdater.off('update-downloaded', done).off('update-not-available', gone).off('error', gone)
        const done = (_event: unknown, _notes: string, name: string) => {
          stop()
          resolve(/\d+\.\d+\.\d+$/.exec(name ?? '')?.[0] ?? null) // "Winch 0.3.0", from the feed
        }
        const gone = () => {
          stop()
          reject(new Error('The update was not downloaded.'))
        }
        autoUpdater.on('update-downloaded', done).on('update-not-available', gone).on('error', gone)
        autoUpdater.checkForUpdates()
      }),
    install: () =>
      new Promise((_resolve, reject) => {
        autoUpdater.once('error', reject)
        autoUpdater.quitAndInstall()
      }),
  }
}

async function ask(options: MessageBoxOptions): Promise<number> {
  // On a window it is a sheet; without one macOS stops the whole main process until the answer. So a window that is out of
  // sight comes back for its question.
  const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
  if (win?.isMinimized()) win.restore()
  else if (win && !win.isVisible()) win.show()
  return (await (win ? dialog.showMessageBox(win, options) : dialog.showMessageBox(options))).response
}

// Fixed sentences: the updater's own errors hold URLs and paths.
const FAILED: Record<UpdateFailure, { message: string; detail: string }> = {
  check: { message: 'Winch could not check for updates', detail: 'Check your connection and try again.' },
  download: { message: 'Winch could not download the update', detail: 'You still have the version you had. Check your connection and try again.' },
  install: { message: 'Winch could not install the update', detail: 'You still have the version you had. Quit Winch, open it again, then check for updates.' },
}

const prompts: UpdatePrompts = {
  offer: async (version) =>
    (await ask({
      message: `Winch ${version} is available`,
      detail: `You have ${app.getVersion()}. Winch asks before it restarts.`,
      buttons: ['Download', 'Later'],
      defaultId: 0,
      cancelId: 1,
    })) === 0,
  ready: async (version) =>
    (await ask({
      message: `Winch ${version} is ready to install`,
      detail: 'Winch restarts to finish the update. If you choose Later, it is finished the next time Winch starts.',
      buttons: ['Restart Now', 'Later'],
      defaultId: 0,
      cancelId: 1,
    })) === 0,
  upToDate: async () => void (await ask({ message: 'Winch is up to date', detail: `You have ${app.getVersion()}, the latest version.`, buttons: ['OK'] })),
  noSource: async () =>
    void (await ask({ message: 'This build has no update source', detail: 'Install a release build to receive updates.', buttons: ['OK'] })),
  moveFirst: async (version) =>
    void (await ask({
      message: `Winch ${version} is available`,
      detail: 'macOS cannot update Winch where it is now. Quit Winch, move it to the Applications folder, then check again.',
      buttons: ['OK'],
    })),
  failed: async (step) =>
    void (await ask({ type: 'warning', ...FAILED[step], buttons: ['OK'] })),
}

function settingsStore(): UpdateStore {
  const file = join(app.getPath('userData'), 'updates.json')
  return {
    read() {
      try {
        return parseSettings(readFileSync(file, 'utf8'))
      } catch (error) {
        return parseSettings((error as NodeJS.ErrnoException).code === 'ENOENT' ? null : '')
      }
    },
    write(settings) {
      writeFileSync(`${file}.tmp`, `${JSON.stringify(settings)}\n`)
      renameSync(`${file}.tmp`, file)
    },
  }
}

const ACTION: Record<UpdatePhase, string> = {
  idle: 'Check for Updates…',
  checking: 'Checking for Updates…',
  downloading: 'Downloading Update…',
  ready: 'Restart to Update…',
  installing: 'Installing Update…',
  stopped: 'Reopen Winch to Update',
}

// Electron's own menu with the two update items in the app menu. The Settings page will show them too (spec
// 2026-11-04-spacevibe-settings, ST4); until it is built the menu is their only place.
function buildMenu(updates: Updates): Menu {
  return Menu.buildFromTemplate([
    {
      label: app.name,
      submenu: [
        { role: 'about' },
        {
          id: 'update-action',
          label: ACTION[updates.phase],
          enabled: updates.phase === 'idle' || updates.phase === 'ready',
          click: () => void updates.act(),
        },
        {
          id: 'update-automatic',
          label: 'Check for Updates Automatically',
          type: 'checkbox',
          checked: updates.automatic,
          enabled: updates.hasFeed,
          click: (item) => updates.setAutomatic(item.checked),
        },
        { type: 'separator' },
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' },
      ],
    },
    { role: 'fileMenu' },
    { role: 'editMenu' },
    { role: 'viewMenu' },
    { role: 'windowMenu' },
  ])
}

// Squirrel cannot write to a read-only volume: the disk image, or the hidden place macOS runs a quarantined copy from. A
// folder that only an administrator may write to is fine, because macOS then asks for the password.
function replaceable(): boolean {
  if (process.execPath.includes('/AppTranslocation/')) return false
  try {
    accessSync(process.execPath, constants.W_OK)
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== 'EROFS'
  }
  return true
}

/** Call once the app is ready. */
export function startUpdates(): void {
  const url = feedUrl()
  const updates: Updates = new Updates({
    feed: url ? createFeed(url) : null,
    prompts,
    store: settingsStore(),
    online: () => net.isOnline(),
    visible: () => BrowserWindow.getAllWindows().some((win) => win.isVisible() && !win.isMinimized()),
    replaceable,
    now: () => Date.now(),
    onChange: () => Menu.setApplicationMenu(buildMenu(updates)),
  })
  Menu.setApplicationMenu(buildMenu(updates))
  if (!updates.hasFeed) return
  setTimeout(() => void updates.tick(), FIRST_TICK)
  setInterval(() => void updates.tick(), TICK)
}
