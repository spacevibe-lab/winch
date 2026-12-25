// Turns an Activity report into the rows and figures of the Activity page (LB7). Pure, so the unit tests need no window.
import type { ActivityFailure, ActivityReport, ActivitySession, InventoryHook, SessionState } from '../../../shared/wire'
import { hookName } from '../hooks/hook-rows'

export type OpenState = Exclude<SessionState, 'ended'>
export type SessionFilter = 'all' | OpenState
export type FailureFilter = 'all' | 'failing' | 'passed' | 'command' | 'hook'

export const STATE_ORDER: OpenState[] = ['waiting', 'running', 'idle', 'unmeasurable']

export interface SessionRow {
  key: string
  session: ActivitySession
  state: OpenState
  title: string
  now: string | null // what its open tool call works on, or the tool's name
  stopBlocked: string | null // why Winch cannot stop it, or null
}

export interface FailureRow {
  key: string
  failure: ActivityFailure
  name: string
  reason: string
  since: 'failing' | 'passed' | 'unknown' // unknown for a hook: the core records later passes of commands only
}

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

export function shortSpan(ms: number): string {
  if (ms < MINUTE) return '<1m'
  if (ms < HOUR) return `${Math.floor(ms / MINUTE)}m`
  if (ms < DAY) return `${Math.floor(ms / HOUR)}h`
  return `${Math.floor(ms / DAY)}d`
}

export function longSpan(ms: number): string {
  if (ms < MINUTE) return 'less than a minute'
  const [n, unit] = ms < HOUR ? [Math.floor(ms / MINUTE), 'minute'] : ms < DAY ? [Math.floor(ms / HOUR), 'hour'] : [Math.floor(ms / DAY), 'day']
  return `${n} ${unit}${n === 1 ? '' : 's'}`
}

export const msSince = (iso: string, now: Date) => Math.max(0, now.getTime() - Date.parse(iso))

// A cost under a cent is not zero.
export const costText = (usd: number) => (usd > 0 && usd < 0.01 ? '<$0.01' : `$${usd.toFixed(2)}`)

// The process check failed, so nothing is known about the thread of this process, or about which Codex processes there are.
const PROCESS_UNKNOWN = 'codex-process-unknown'

// A Codex process has no title before its first prompt; the core then makes one from the date and the pid.
const titleOf = (s: ActivitySession) => (s.id.startsWith('pid:') && s.reasonCode !== PROCESS_UNKNOWN ? 'New session' : s.title)

export const projectText = (s: ActivitySession) => s.project ?? (s.reasonCode === PROCESS_UNKNOWN ? 'Project not known' : 'No project yet')

// Why the list may lack sessions, in the core's words, or null.
export const missingSessions = (report: ActivityReport): string | null => report.unmeasurable.find((u) => u.code === PROCESS_UNKNOWN)?.text ?? null

// Stop takes an agent and an id, never a pid. The core refuses an id that ends in ":unknown", and where two processes have
// one id it would stop the first it finds, which need not be the one on the row.
function stopBlocked(s: ActivitySession, all: ActivitySession[]): string | null {
  if (s.id.endsWith(':unknown')) return `Winch cannot stop it: the process with pid ${s.pid} could not be checked.`
  if (all.some((o) => o !== s && o.state !== 'ended' && o.cli === s.cli && o.id === s.id)) return 'Winch cannot stop it: this session is open in more than one process, and Winch cannot tell them apart.'
  return null
}

// A session that has ended is not listed: the page counts open sessions. The oldest comes first and a list keeps its order
// while its ages move; only a waiting session goes by how long it has waited.
export function sessionRows(report: ActivityReport, short: (text: string) => string = (text) => text): SessionRow[] {
  const waited = (s: ActivitySession) => (s.state === 'waiting' ? (s.lastWriteAgoMs ?? 0) : 0)
  return report.sessions
    .flatMap((session): SessionRow[] => {
      const { state, currentTool } = session
      if (state === 'ended') return []
      // The open tool of a waiting session is the question itself.
      const now = state === 'waiting' || !currentTool ? null : short(currentTool.target) || currentTool.name
      return [{ key: `${session.cli}:${session.id}:${session.pid}`, session, state, title: titleOf(session), now, stopBlocked: stopBlocked(session, report.sessions) }]
    })
    .sort(
      (a, b) =>
        STATE_ORDER.indexOf(a.state) - STATE_ORDER.indexOf(b.state) ||
        waited(b.session) - waited(a.session) ||
        (b.session.ageMs ?? -1) - (a.session.ageMs ?? -1) ||
        a.key.localeCompare(b.key),
    )
}

export function countSessions(rows: SessionRow[]) {
  const by = (state: OpenState) => rows.filter((r) => r.state === state)
  const waits = by('waiting').flatMap((r) => r.session.lastWriteAgoMs ?? [])
  return {
    all: rows.length,
    waiting: by('waiting').length,
    running: by('running').length,
    idle: by('idle').length,
    unmeasurable: by('unmeasurable').length,
    longestWait: waits.length > 0 ? Math.max(...waits) : null,
  }
}

// What the open sessions cost together, and how many of them that covers.
export function costSummary(rows: SessionRow[]): string {
  if (rows.length === 0) return 'What your agents are doing now'
  const costs = rows.flatMap((r) => r.session.cost?.usd ?? [])
  const sessions = `${rows.length} ${rows.length === 1 ? 'session' : 'sessions'}`
  if (costs.length === 0) return `Cost is not known for ${sessions}`
  const known = costs.length === rows.length ? sessions : `${costs.length} of ${sessions}`
  return `About ${costText(costs.reduce((sum, usd) => sum + usd, 0))} so far in ${known}, at API rates`
}

const SINCE_ORDER: FailureRow['since'][] = ['failing', 'unknown', 'passed']

const matches = (query: string, ...texts: (string | null)[]) => {
  const q = query.trim().toLowerCase()
  return !q || texts.some((t) => t?.toLowerCase().includes(q))
}

export const filterSessions = (rows: SessionRow[], filter: SessionFilter, project: string | null, query: string) =>
  rows.filter((r) => (filter === 'all' || r.state === filter) && (!project || r.session.project === project) && matches(query, r.title, r.session.project, r.now))

// A hook goes by the name the Hooks page gives it, while it is still there. Commands that still fail come first, then the ones
// nothing later is known about, each group with its latest failure first.
export function failureRows(report: ActivityReport, hooks: InventoryHook[], short: (text: string) => string): FailureRow[] {
  const last = (f: ActivityFailure) => (f.last ? Date.parse(f.last) : 0)
  return report.failures
    .map((failure): FailureRow => {
      const hook = failure.hook && hooks.find((h) => h.hash === failure.hook!.hash)
      return { key: `${failure.kind}:${failure.cli}:${failure.key}`, failure, name: hook ? hookName(hook) : short(failure.title), reason: short(failure.reason), since: failure.laterPass !== null ? 'passed' : failure.kind === 'hook' ? 'unknown' : 'failing' }
    })
    .sort((a, b) => SINCE_ORDER.indexOf(a.since) - SINCE_ORDER.indexOf(b.since) || last(b.failure) - last(a.failure) || a.key.localeCompare(b.key))
}

export function countFailures(rows: FailureRow[]) {
  const count = (test: (r: FailureRow) => boolean) => rows.filter(test).length
  return {
    all: rows.length,
    failing: count((r) => r.since === 'failing'),
    passed: count((r) => r.since === 'passed'),
    command: count((r) => r.failure.kind === 'command'),
    hook: count((r) => r.failure.kind === 'hook'),
  }
}

export const filterFailures = (rows: FailureRow[], filter: FailureFilter, project: string | null, query: string) =>
  rows.filter(
    (r) =>
      (filter === 'all' || r.since === filter || r.failure.kind === filter) &&
      (!project || r.failure.projects.includes(project)) &&
      matches(query, r.name, r.failure.title, r.reason, ...r.failure.projects),
  )

export const projectsOf = (names: (string | null)[]): { name: string; count: number }[] =>
  [...Map.groupBy(names.filter((n) => n !== null), (n) => n)].map(([name, own]) => ({ name, count: own.length })).sort((a, b) => a.name.localeCompare(b.name))
