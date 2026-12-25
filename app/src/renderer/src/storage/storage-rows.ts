// What the Storage page lists, from one `clean.scan`: the session logs of each agent by age, and the caches (LB7).
import type { CleanLock, CleanMoveResult, CleanProgress, CleanPutBackResult, CleanScan, LogAge } from '@shared/wire'

export const AGES: LogAge[] = [30, 90, 180]
const DEFAULT_AGE: LogAge = 90

export interface Size {
  files: number
  bytes: number
}
export interface LogRow {
  cli: string
  path: string | null
  state: 'measured' | 'unreadable'
  sizes: Partial<Record<LogAge, Size>>
  lock: CleanLock | null
}
export interface CacheRow extends Size {
  id: string
  cli: string
  name: string
  path: string
  lock: CleanLock | null
}
export interface Picks {
  logs: Record<string, LogAge>
  caches: string[]
}
export type StorageFilter = 'all' | 'logs' | 'caches' | 'used'

export const NO_PICKS: Picks = { logs: {}, caches: [] }

// What each allowlisted cache holds, in words. The allowlist and its evidence are the core's (docs/internals/clean.md).
const CACHE_NAMES: Record<string, string> = {
  'claude:cache': 'Catalogs and changelog',
  'claude:shell-snapshots': 'Shell snapshots',
  'claude:session-env': 'Session environments',
  'claude:debug': 'Debug logs',
  'claude:image-cache': 'Old images',
  'claude:statsig': 'Feature flags',
  'claude:todos': 'Old task lists',
  'codex:cache': 'App and plugin catalogs',
  'codex:shell_snapshots': 'Shell snapshots',
}
const LOG_FOLDERS: Record<string, string> = { claude: 'projects', codex: 'sessions' }

const add = (a: Size, b: Size): Size => ({ files: a.files + b.files, bytes: a.bytes + b.bytes })
const sum = (sizes: Size[]): Size => sizes.reduce(add, { files: 0, bytes: 0 })

// Finder's units: 1 GB is 1,000 MB.
export function byteText(bytes: number): string {
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let value = bytes
  let unit = 0
  const round = () => (unit > 0 && value < 9.95 ? Math.round(value * 10) / 10 : Math.round(value))
  while (round() >= 1000 && unit < units.length - 1) {
    value /= 1000
    unit++
  }
  return `${round()} ${units[unit]}`
}

export const fileText = (n: number): string => `${n.toLocaleString('en-US')} ${n === 1 ? 'file' : 'files'}`

// An agent with no logs folder has nothing to list. One whose folder cannot be counted stays, so that it never looks empty.
export function logRows(scan: CleanScan, roots: Record<string, string>): LogRow[] {
  return scan.clis.flatMap(({ cli, logs, locks }) => {
    if (logs.state === 'missing') return []
    const path = roots[cli] && LOG_FOLDERS[cli] ? `${roots[cli]}/${LOG_FOLDERS[cli]}` : null
    // A linked folder is measured and empty in the core's answer, and named in its problems.
    const named = path !== null && (scan.problems ?? []).some((p) => p.startsWith(`${path} `))
    return [
      {
        cli,
        path,
        state: named ? 'unreadable' : logs.state,
        sizes: Object.fromEntries(logs.buckets.map(({ olderThanDays, files, bytes }) => [olderThanDays, { files, bytes }])),
        lock: locks.logs,
      },
    ]
  })
}

// The biggest first, because the page is read for what takes the space.
export function cacheRows(scan: CleanScan): CacheRow[] {
  return scan.clis
    .flatMap(({ cli, caches, locks }) => caches.map(({ id, path, files, bytes }) => ({ id, cli, name: CACHE_NAMES[id] ?? id.slice(id.indexOf(':') + 1), path, files, bytes, lock: locks.caches })))
    .sort((a, b) => b.bytes - a.bytes || a.id.localeCompare(b.id))
}

// A process check that failed says nothing about use, so those rows are locked and not in use.
export const inUse = (row: { lock: CleanLock | null }): boolean => row.lock !== null && row.lock.reason !== 'processUnknown'

// The youngest age holds every older one, so it is all of an agent's logs that can be picked.
export const allOf = (row: LogRow): Size | null => AGES.map((age) => row.sizes[age]).find((size) => size) ?? null
export const canPickLogs = (row: LogRow): boolean => row.lock === null && allOf(row) !== null

export function countStorage(logs: LogRow[], caches: CacheRow[]): Record<'logs' | 'caches' | 'used' | 'all', Size> & { sessions: number } {
  const open = sum(logs.filter((r) => !r.lock).map((r) => allOf(r) ?? { files: 0, bytes: 0 }))
  const free = sum(caches.filter((r) => !r.lock))
  const used = sum([...logs.filter(inUse).map((r) => allOf(r) ?? { files: 0, bytes: 0 }), ...caches.filter(inUse)])
  const sessions = new Set([...logs, ...caches].flatMap((r) => r.lock?.sessions.map((id) => `${r.cli}:${id}`) ?? []))
  return { logs: open, caches: free, used, all: add(open, free), sessions: sessions.size }
}

export function filterStorage(logs: LogRow[], caches: CacheRow[], filter: StorageFilter): { logs: LogRow[]; caches: CacheRow[] } {
  if (filter === 'logs') return { logs: logs.filter(canPickLogs), caches: [] }
  if (filter === 'caches') return { logs: [], caches: caches.filter((r) => !r.lock) }
  if (filter === 'used') return { logs: logs.filter((r) => inUse(r) && allOf(r)), caches: caches.filter(inUse) }
  return { logs, caches }
}

// The age a tick on the row stands for: 90 days, or the oldest younger age when nothing is that old.
export const tickAge = (row: LogRow): LogAge | null => (row.sizes[DEFAULT_AGE] ? DEFAULT_AGE : (AGES.find((age) => row.sizes[age]) ?? null))

export function pickAge(picks: Picks, cli: string, age: LogAge | null): Picks {
  const logs = { ...picks.logs }
  if (age === null || logs[cli] === age) delete logs[cli]
  else logs[cli] = age
  return { ...picks, logs }
}

export const pickCache = (picks: Picks, id: string): Picks => ({ ...picks, caches: picks.caches.includes(id) ? picks.caches.filter((c) => c !== id) : [...picks.caches, id] })

// A new scan can lock or empty what was picked, so only what can still be moved counts.
export function validPicks(picks: Picks, logs: LogRow[], caches: CacheRow[]): Picks {
  return {
    logs: Object.fromEntries(Object.entries(picks.logs).filter(([cli, age]) => logs.some((r) => r.cli === cli && !r.lock && r.sizes[age]))),
    caches: picks.caches.filter((id) => caches.some((r) => r.id === id && !r.lock)),
  }
}

export function pickedSize(picks: Picks, logs: LogRow[], caches: CacheRow[]): Size {
  return sum([...logs.flatMap((r) => r.sizes[picks.logs[r.cli]] ?? []), ...caches.filter((r) => picks.caches.includes(r.id))])
}

// The ticks a move did not take stay.
export const withoutPicks = (picks: Picks, moved: Picks): Picks => ({
  logs: Object.fromEntries(Object.entries(picks.logs).filter(([cli]) => !moved.logs[cli])),
  caches: picks.caches.filter((id) => !moved.caches.includes(id)),
})

export const moveParams = (picks: Picks) => ({
  logs: Object.entries(picks.logs).map(([cli, olderThanDays]) => ({ cli, olderThanDays })),
  caches: picks.caches,
})

export function progressText({ phase, done, total }: CleanProgress): string {
  return `${phase === 'reading' ? 'Saving usage' : 'Moving'} ${total > 0 ? Math.floor((100 * done) / total) : 0}%`
}

// What the put-back of an interrupted move did, for its toast.
export function putBackText({ files, trashed, left }: CleanPutBackResult): { done: string; partial: string | null } {
  const partial = [
    trashed > 0 && `${fileText(trashed)} had a newer one in its place and went to the Trash.`,
    left > 0 && `${fileText(left)} could not go back and ${left === 1 ? 'stays' : 'stay'} in Winch's folder.`,
  ].filter(Boolean)
  const nothing = files + trashed + left === 0
  return { done: nothing ? 'The files are already back' : `Put back ${fileText(files)}`, partial: partial.join(' ') || null }
}

// What of the picks was not moved and why, a sentence per pick; null when everything has moved. The core leaves a log
// out without a reason when its session has opened since the scan, so what moved is compared with what was listed.
export function stayedText({ groups }: CleanMoveResult, picks: Picks, logs: LogRow[], caches: CacheRow[], agentName: (id: string) => string): string | null {
  const said = groups.flatMap(({ id, moved, stayed, reason }) => {
    const cache = caches.find((r) => r.id === id)
    if (cache) {
      if (stayed === 0 && moved.files > 0) return []
      return [`${cache.name} of ${agentName(cache.cli)} was ${moved.files > 0 ? 'only partly' : 'not'} moved. ${reason ?? 'It changed after the last scan.'}`]
    }
    const row = logs.find((r) => `logs:${r.cli}` === id)
    if (!row) return []
    const left = Math.max(stayed, (row.sizes[picks.logs[row.cli]]?.files ?? 0) - moved.files)
    return left > 0 ? [`${left.toLocaleString('en-US')} ${left === 1 ? 'log' : 'logs'} of ${agentName(row.cli)} not moved. ${reason ?? 'Something changed or was opened after the last scan.'}`] : []
  })
  return said.length > 0 ? said.join(' ') : null
}
