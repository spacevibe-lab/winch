// The update flow (EL-R7), free of Electron so it can be tested: when to check, what to ask, what the menu shows.
// It never downloads or installs without a click. docs/internals/updates.md describes it.

/** The update source. `updater.ts` gives the real one; a build without a feed has none. */
export interface UpdateFeed {
  /** The newer version, or null when this one is the latest. */
  check(): Promise<string | null>
  /**
   * Downloads and unpacks the latest version, and says which that was: a newer one can come out while the offer is open.
   * From then on macOS puts it in place the next time Winch starts.
   */
  download(): Promise<string | null>
  /** Quits and starts the new version. It settles only when that fails. */
  install(): Promise<never>
}

export type UpdateFailure = 'check' | 'download' | 'install'

/** What the person sees. Each one ends when the person answers it. */
export interface UpdatePrompts {
  offer(version: string): Promise<boolean>
  ready(version: string): Promise<boolean>
  upToDate(): Promise<void>
  noSource(): Promise<void>
  moveFirst(version: string): Promise<void>
  failed(step: UpdateFailure): Promise<void>
}

export interface UpdateSettings {
  automatic: boolean
  /** When the last check started, in milliseconds since 1970, or null before the first. */
  lastCheck: number | null
}

export interface UpdateStore {
  read(): UpdateSettings
  /** Throws when the settings could not be kept. */
  write(settings: UpdateSettings): void
}

// `stopped` lasts until Winch is opened again: after a failed restart, Electron's updater answers every later download
// wrongly and can restart the app when its last window closes.
export type UpdatePhase = 'idle' | 'checking' | 'downloading' | 'ready' | 'installing' | 'stopped'

export interface UpdatesOptions {
  feed: UpdateFeed | null
  prompts: UpdatePrompts
  store: UpdateStore
  online: () => boolean
  /** Whether a window is on screen. A check nobody asked for waits for one, because it may end in a question. */
  visible: () => boolean
  /** False where macOS would refuse to replace the app: on the disk image, or run from a quarantined copy. */
  replaceable: () => boolean
  now: () => number
  onChange: () => void
}

export const DAY = 24 * 60 * 60 * 1000

/** Reads the settings file's text. `null` is no file yet: checks are on until the person turns them off. */
export function parseSettings(text: string | null): UpdateSettings {
  if (text === null) return { automatic: true, lastCheck: null }
  try {
    const value = JSON.parse(text) as Partial<UpdateSettings> | null
    if (typeof value?.automatic === 'boolean') {
      return { automatic: value.automatic, lastCheck: typeof value.lastCheck === 'number' ? value.lastCheck : null }
    }
  } catch {
    // Falls through: the file may have said "off".
  }
  return { automatic: false, lastCheck: null }
}

const RELEASE = /^(\d+)\.(\d+)\.(\d+)$/

/**
 * Reads the feed `scripts/update-feed.mjs` writes: its version when that is newer than `current`, else null. Anything
 * but three numbers throws, so a broken feed is a failed check and never "up to date".
 */
export function newerRelease(feed: unknown, current: string): string | null {
  const latest = (feed as { currentRelease?: unknown } | null)?.currentRelease
  const theirs = typeof latest === 'string' ? RELEASE.exec(latest) : null
  const ours = RELEASE.exec(current)
  if (!theirs || !ours) throw new Error('The update feed has no usable version.')
  for (let i = 1; i <= 3; i++) {
    const difference = Number(theirs[i]) - Number(ours[i])
    if (difference !== 0) return difference > 0 ? theirs[0] : null
  }
  return null
}

export class Updates {
  private settings: UpdateSettings
  private current: UpdatePhase = 'idle'
  private version: string | null = null
  private busy = false

  constructor(private readonly o: UpdatesOptions) {
    this.settings = o.store.read()
  }

  get phase(): UpdatePhase {
    return this.current
  }

  get hasFeed(): boolean {
    return this.o.feed !== null
  }

  get automatic(): boolean {
    return this.hasFeed && this.settings.automatic
  }

  /** The setting as it now stands: unchanged when it could not be kept. */
  setAutomatic(automatic: boolean): void {
    try {
      this.save({ ...this.settings, automatic })
    } catch {
      // A choice that would be gone after a restart is not shown as made.
    }
    this.o.onChange()
  }

  /** Called now and then: checks at most once a day, and only when the person left the checks on. */
  async tick(): Promise<void> {
    const { lastCheck } = this.settings
    const now = this.o.now()
    // A time in the future comes from a clock that was wrong; it must not hold the checks back.
    const due = lastCheck === null || lastCheck > now || now - lastCheck >= DAY
    if (!this.automatic || this.current !== 'idle' || !due || !this.o.online() || !this.o.visible()) return
    await this.alone(() => this.check(false))
  }

  /** The menu item: a check the person asked for, or the restart into a version already downloaded. */
  async act(): Promise<void> {
    if (this.current === 'stopped') return
    await this.alone(async () => {
      if (!this.o.feed) return this.o.prompts.noSource()
      if (this.current === 'ready' && this.version) return this.install(this.o.feed, this.version)
      return this.check(true)
    })
  }

  /** One flow at a time: a second click while a question is open does nothing. */
  private async alone(flow: () => Promise<void>): Promise<void> {
    if (this.busy) return
    this.busy = true
    try {
      await flow()
    } finally {
      this.busy = false
    }
  }

  private async check(asked: boolean): Promise<void> {
    const { feed, prompts } = this.o
    if (!feed) return
    this.enter('checking')
    let version: string | null
    try {
      // Kept before the request, so a check that fails still counts for the day. A check that cannot be counted is
      // made only when the person asked for it: otherwise it would repeat every hour.
      try {
        this.save({ ...this.settings, lastCheck: this.o.now() })
      } catch (error) {
        if (!asked) throw error
      }
      version = await feed.check()
    } catch {
      this.enter('idle')
      if (asked) await prompts.failed('check')
      return
    }
    this.enter('idle')
    if (version === null) {
      if (asked) await prompts.upToDate()
      return
    }
    if (!this.o.replaceable()) return prompts.moveFirst(version)
    if (!(await prompts.offer(version))) return
    this.enter('downloading')
    try {
      this.version = (await feed.download()) ?? version
    } catch {
      this.enter('idle')
      await prompts.failed('download')
      return
    }
    await this.install(feed, this.version)
  }

  private async install(feed: UpdateFeed, version: string): Promise<void> {
    this.enter('ready')
    if (!(await this.o.prompts.ready(version))) return
    this.enter('installing')
    try {
      await feed.install()
    } catch {
      this.enter('stopped')
      await this.o.prompts.failed('install')
    }
  }

  private save(settings: UpdateSettings): void {
    this.o.store.write(settings)
    this.settings = settings
  }

  private enter(phase: UpdatePhase): void {
    this.current = phase
    this.o.onChange()
  }
}
