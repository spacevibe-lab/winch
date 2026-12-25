// What the Limits page says, worked out from one `limits.read`. The core reports the share used; the share left is made
// here and nowhere else (docs/internals/limits.md). The clock is always an argument.
import type { LimitsEntry, LimitsWindow, RegistryAgent } from '@shared/wire'

const MINUTE = 60
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
const STALE_AFTER = 6 * HOUR // shown but never judged from here on
const COUNTDOWN_LEAD = HOUR // LC3, LC4
const FIVE_HOURS = 300
const WEEK = 10_080
const LAST_DATE = 8.64e12 // the last moment JavaScript can write; formatting a later one throws

export const ALL_MODELS = 'All models'

export type Tone = 'warn' | 'bad'

export interface WindowRow {
  key: string
  name: string
  scope: string
  left: number | null // whole percent, null once the reset has passed
  over: boolean
  timeLeft: number | null // percent of the window still to go; null when its length or its share is not known
  tone: Tone | null
  behind: boolean // used up faster than time passes
  resetsAt: number
  counting: boolean
}

export interface AgentLimits {
  id: string
  name: string
  plan: string | null
  readAt: number | null
  stale: boolean
  note: string | null // the one line in place of the windows
  windows: WindowRow[]
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

export function windowName({ id, minutes }: Pick<LimitsWindow, 'id' | 'minutes'>): string {
  if (minutes === WEEK) return 'Weekly'
  if (minutes && minutes % (24 * 60) === 0) return `${minutes / (24 * 60)}-day`
  if (minutes && minutes % 60 === 0) return `${minutes / 60}-hour`
  return capital(id.split(':')[0].replaceAll('_', ' '))
}

// RD30 and the redesign spec's pace thresholds: pace counts once a tenth of the window has passed; 5% left or less always
// counts. A stale reading is not judged.
function judge(left: number, timeLeft: number | null): { tone: Tone | null; behind: boolean } {
  const lag = timeLeft !== null && timeLeft <= 90 ? timeLeft - left : 0
  return { tone: left <= 5 || lag > 15 ? 'bad' : lag > 3 ? 'warn' : null, behind: lag > 3 }
}

// The share left as it is written: any share left at all is at least 1%, so 0% is only written for nothing left.
const wholeLeft = (used: number) => (used >= 100 ? 0 : Math.min(100, Math.max(1, Math.round(100 - used))))

// What is written is what is judged, so that a row's figure and its triangle never disagree.
function windowRow(cli: string, w: LimitsWindow, index: number, stale: boolean, now: number): WindowRow {
  const togo = w.resetsAt - now
  const known = w.current && togo > 0
  const left = wholeLeft(w.usedPercent)
  const timeLeft = known && w.minutes ? Math.round(Math.min(100, (togo / (w.minutes * MINUTE)) * 100)) : null
  const judged = known && !stale ? judge(left, timeLeft) : { tone: null, behind: false }
  return {
    key: `${cli}:${index}:${w.id}`, // two windows the agent did not name apart have one id
    name: windowName(w),
    scope: w.scope ?? (w.id.includes('scoped') ? 'Some models' : ALL_MODELS),
    left: known ? left : null,
    over: known && w.usedPercent > 100,
    timeLeft,
    ...judged,
    resetsAt: Math.min(w.resetsAt, LAST_DATE),
    counting: known && (w.minutes === FIVE_HOURS || w.minutes === WEEK) && togo <= COUNTDOWN_LEAD,
  }
}

function noteOf(entry: LimitsEntry, name: string, shown: number): string | null {
  if (entry.state === 'measured') return shown > 0 ? null : 'No usage window applies right now.'
  if (entry.state === 'unreadable') return `The usage record of ${name} could not be read.`
  if (entry.state === 'notMeasurable') return `${name} records no usage limit.`
  if (entry.cli === 'claude') return 'No reading yet. Open /usage in Claude Code to record one.'
  return `No reading yet. ${name} records one with its next reply.`
}

// The agents on this Mac in registry order; `limits.read` also reports one the registry does not know. A window its agent
// marks as not applying now is left out.
export function buildLimits(entries: LimitsEntry[], registry: RegistryAgent[], now: number): AgentLimits[] {
  return registry.flatMap(({ id, name }) => {
    const entry = entries.find((e) => e.cli === id)
    if (!entry || entry.state === 'notInstalled') return []
    const stale = entry.at !== null && now - entry.at >= STALE_AFTER
    const windows = entry.windows.filter((w) => w.active).map((w, index) => windowRow(id, w, index, stale, now))
    return [{ id, name, plan: entry.plan && capital(entry.plan), readAt: entry.at, stale, note: noteOf(entry, name, windows.length), windows }]
  })
}

// The window with the least left; one over its limit comes before one that is just used up.
export function tightest(agent: AgentLimits): WindowRow | null {
  const rank = (w: WindowRow) => (w.over ? -1 : w.left!)
  return agent.windows.filter((w) => w.left !== null).reduce<WindowRow | null>((least, w) => (least === null || rank(w) < rank(least) ? w : least), null)
}

export const shareText = (w: WindowRow) => (w.left === null ? '?' : w.over ? 'Over' : `${w.left}%`)

export function shareHint(w: WindowRow): string {
  if (w.left === null) return 'Not known: it was reset after the last reading'
  const left = w.over ? 'Over the limit' : `${w.left}% left`
  return w.timeLeft === null ? left : `${left}, ${w.timeLeft}% of the time to go`
}

export function ago(at: number, now: number): string {
  const s = Math.max(0, now - at)
  if (s < MINUTE) return 'just now'
  if (s < HOUR) return `${Math.floor(s / MINUTE)}m ago`
  return s < DAY ? `${Math.floor(s / HOUR)}h ago` : `${Math.floor(s / DAY)}d ago`
}

export function resetsIn({ resetsAt, left, counting }: WindowRow, now: number): string {
  const s = Math.max(0, Math.floor(resetsAt - now))
  if (left === null) return 'Passed'
  const two = (n: number) => String(n).padStart(2, '0')
  if (counting) return s >= HOUR ? `1:00:${two(s % MINUTE)}` : `${two(Math.floor(s / MINUTE))}:${two(s % MINUTE)}`
  if (s < HOUR) return `${Math.floor(s / MINUTE)}m`
  if (s < DAY) return `${Math.floor(s / HOUR)}h ${Math.floor((s % HOUR) / MINUTE)}m`
  return `${Math.floor(s / DAY)}d ${Math.floor((s % DAY) / HOUR)}h`
}

// A clock is on the page, or will be within a minute.
export const needsSeconds = (agents: AgentLimits[], now: number) =>
  agents.some((a) => a.windows.some((w) => w.counting || (w.left !== null && w.resetsAt - now <= COUNTDOWN_LEAD + MINUTE)))

export interface Reset {
  key: string
  at: number
  names: string
  from: number // percent of the axis
  flip: boolean // its words stand before the dot, at the end of the axis
  level: number // the line it stands on, so that no words cover others
}

export const AXIS = 7 * DAY
// Percent of the axis a dot, its clock time and its names take in the smallest window: 17 for "5-hour".
const wordsWidth = (names: string) => 4 + 1.1 * (6 + names.length)

// A scoped window is named with its scope, unless the same window for all models is reset with it.
function namesOf(own: WindowRow[]): string {
  const whole = new Set(own.filter((w) => w.scope === ALL_MODELS).map((w) => w.name))
  return [...new Set(own.map((w) => (whole.has(w.name) ? w.name : `${w.name} ${w.scope}`)))].join(', ')
}

// One dot per moment: windows that are reset together share it.
export function nextResets(agent: AgentLimits, now: number): Reset[] {
  const ahead = agent.windows.filter((w) => w.left !== null && w.resetsAt - now <= AXIS).sort((a, b) => a.resetsAt - b.resetsAt)
  const groups: WindowRow[][] = []
  for (const w of ahead) {
    const last = groups.at(-1)
    if (last && w.resetsAt - last[0].resetsAt < MINUTE) last.push(w)
    else groups.push([w])
  }
  const ends: number[] = [] // where the words end on each line
  return groups.map((own) => {
    const from = ((own[0].resetsAt - now) / AXIS) * 100
    const names = namesOf(own)
    const words = wordsWidth(names)
    const flip = from + words > 100
    const [start, end] = flip ? [from - words, from] : [from, from + words]
    const free = ends.findIndex((e) => e <= start)
    const level = free < 0 ? ends.length : free
    ends[level] = end
    return { key: own[0].key, at: own[0].resetsAt, names, from, flip, level }
  })
}

// The local midnights on the axis, by the calendar and not by 24 hours, so that a clock change moves none of them.
export function midnights(now: number): { at: number; from: number }[] {
  const start = new Date(now * 1000)
  return Array.from({ length: 7 }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i + 1).getTime() / 1000)
    .map((at) => ({ at, from: ((at - now) / AXIS) * 100 }))
    .filter(({ from }) => from < 100)
}
