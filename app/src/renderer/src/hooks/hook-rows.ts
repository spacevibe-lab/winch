// Turns the hooks of `loadout.rows` into the rows of the Hooks page (HK1). Pure.
import type { HookCell, HookDay, HookOff, InventoryHook, ItemCell, LoadoutRows, RegistryAgent } from '../../../shared/wire'
import type { Rows } from '../switched-off'
import { holds, lastSeen, measuredCount, type LastUsed, type SlotState, type Source, type Toggle } from '../equipment/item-rows'

export interface HookSlot {
  agent: RegistryAgent
  look?: 'off' | 'waiting' // it has the hook but does not run it: turned off, or Codex waits for a review
  off: HookOff | null // why
  state: SlotState // `notRead` is the empty slot: no such event, or a project hook of another agent
  title?: string // says which of the two an empty slot is
  file: string | null // where the agent has it
  removable: boolean // it stands in a file Winch changes
  keeps: string | null // Codex's config.toml when the hook stands there: Winch only reads that file, so a removal leaves it
  partlyRead: boolean // another of its hook files could not be read, so it may have the hook there too
  copies: number // how often it stands there
  sameFile: string[] // other agents whose hook file is this very file, through a link: they lose the hook too
  offToo: string[] // names of agents turned off in Winch that read this very file: they lose the hook too
  cell: HookCell
  copyTo: string | null // the file a copy would go into
  hint?: string
  copyDrops: string | null // a field this hook has and a copy leaves out
  toggle: Toggle
}

export interface HookRow {
  key: string
  name: string // the first script's file name, else the command
  event: string
  matcher: string | null
  command: string
  hides: NonNullable<InventoryHook['hides']> // what the command does not show as it is
  owner: string
  project: string | null
  readOnly: 'plugin' | 'project' | 'config' | null // config: only in Codex's config.toml
  file: string
  offHas: boolean // an agent that is turned off in Winch has it too
  missingScripts: string[] // the scripts of a hook that has none left
  slots: HookSlot[]
  members: InventoryHook[]
  realFile: Record<string, string> // each hook file with links followed
  hash: string
  countShared: boolean // the logs cannot tell its runs from those of another row with this event and command
}

export type HookFilter =
  | { kind: 'all' | 'errors' | 'scriptMissing' | 'notRunning' | 'neverRan' | 'addedRecently' }
  | { kind: 'event'; event: string }

const EVENT_TEXT: Record<string, string> = {
  SessionStart: 'when a session starts',
  UserPromptSubmit: 'when you send a prompt',
  PreModelRequest: 'before a request to the model',
  PostModelRequest: 'after the model answers',
  PreToolUse: 'before a tool runs',
  PermissionRequest: 'when the agent asks for permission',
  PostToolUse: 'after a tool runs',
  PostToolUseFailure: 'after a tool fails',
  Notification: 'when the agent asks for attention',
  SubagentStart: 'when a subagent starts',
  SubagentStop: 'when a subagent finishes',
  Elicitation: 'when an MCP server asks for input',
  ElicitationResult: 'after you answer an MCP server',
  TeammateIdle: 'when a teammate is about to go idle',
  PreCompact: 'before the conversation is compacted',
  PostCompact: 'after the conversation is compacted',
  Interrupt: 'when you interrupt the agent',
  Stop: 'when the agent finishes a reply',
  StopFailure: 'when a reply ends in an API error',
  SessionEnd: 'when a session ends',
}
export const eventText = (event: string): string => EVENT_TEXT[event] ?? ''

// Only these events match on a tool's name; the others match on a source, a type or an agent.
export const matchesTools = (event: string) => ['PreToolUse', 'PermissionRequest', 'PostToolUse', 'PostToolUseFailure'].includes(event)

// Claude Code's events in its own order, with each event only another agent has put before the one that follows it there.
export function eventOrder(events: Record<string, string[]>): string[] {
  const order = [...(events.claude ?? [])]
  for (const [cli, own] of Object.entries(events)) {
    if (cli === 'claude') continue
    for (const [i, event] of [...own.entries()].reverse()) {
      if (order.includes(event)) continue
      const next = order.indexOf(own[i + 1])
      order.splice(next < 0 ? order.length : next, 0, event)
    }
  }
  return order
}

// The core lists only absolute script paths; `~/x.sh` and `${CLAUDE_PLUGIN_ROOT}/x.py` are found in the text.
const SCRIPT = /(?:^|[\s'"=/])([^\s'"/;|&()]+\.(?:sh|bash|zsh|js|mjs|cjs|ts|py|rb))(?=$|[\s'";|&)])/
// A line break ends a command, so it must not look like a space where the text stands on one line.
export const oneLine = (text: string) => text.trim().replace(/[ \t]*\n\s*/g, ' ↵ ')
const baseName = (path: string) => path.split('/').at(-1)!
export const hookName = (hook: Pick<InventoryHook, 'command' | 'paths'>): string =>
  (hook.paths[0] && baseName(hook.paths[0])) || SCRIPT.exec(hook.command)?.[1] || oneLine(hook.command)

export function hookAgents(loadout: LoadoutRows, registry: RegistryAgent[]): RegistryAgent[] {
  return registry.filter(
    (a) =>
      a.supports.hook &&
      (loadout.folders.some((f) => f.kind === 'hook' && f.ownedBy === a.id && f.copyTarget) || loadout.hooks.some((h) => h.cliCells[a.id]?.state === 'unknown')),
  )
}

// One row per event, matcher and command: Claude Code's and Codex's own hooks share one. A plugin's or a project's hook
// is a row of its own, because the file it stands in is part of what it is. An empty matcher means the same as none.
const isOwn = (h: InventoryHook) => !h.project && h.owner === 'user'
const rowKey = (h: InventoryHook) => JSON.stringify([isOwn(h) ? 'own' : h.file, h.owner, h.key, h.matcher || null])

// The core's cells say `scanning` until a scan has finished, also after one failed, so the caller says which it is.
export function buildHookRows(loadout: Rows, registry: RegistryAgent[], scanFailed = false): HookRow[] {
  const agents = hookAgents(loadout, registry)
  const order = eventOrder(loadout.events)
  const place = (event: string) => (order.includes(event) ? order.indexOf(event) : order.length)
  const realFile = Object.fromEntries(loadout.folders.filter((f) => f.kind === 'hook').map((f) => [f.path, f.realPath]))
  const off = loadout.off ?? []
  const hidden = loadout.hooks.filter((h) => off.some((a) => a.id === h.cli))
  const groups = [...Map.groupBy(loadout.hooks.filter((h) => !hidden.includes(h)), rowKey)]
  // Rows an agent whose runs are counted has, by the identity the logs use.
  const counted = Map.groupBy(groups.filter(([, members]) => members.some((m) => m.cliCells[m.cli]?.state === 'counted')), ([, members]) => members[0].hash)

  const rows = groups.map(([key, members]): HookRow => {
    const first = members[0]
    const offHas = hidden.some((h) => rowKey(h) === key)
    const readOnly = members.some((m) => m.removable) ? null : first.project ? 'project' : isOwn(first) ? 'config' : 'plugin'
    const slots = agents.map((agent): Omit<HookSlot, 'toggle'> => {
      const own = members.filter((m) => m.cli === agent.id)
      const reported = first.cliCells[agent.id] ?? { state: 'missing' }
      const cell: HookCell = scanFailed && reported.state === 'scanning' ? { state: 'unmeasurable', reason: 'The logs could not be scanned' } : reported
      const base = { agent, cell, off: null, file: null, removable: false, keeps: null, partlyRead: false, copies: own.length, sameFile: [], offToo: [], copyTo: null, copyDrops: null }
      if (own.length > 0) {
        const removable = own.filter((m) => m.removable)
        const at = removable[0] ?? own[0]
        const notRun = own.every((m) => m.off) ? own[0].off! : null // another copy of it may run
        const sameFile = members.filter((m) => m.cli !== agent.id && realFile[m.file] === realFile[at.file]).map((m) => m.cli)
        return {
          ...base,
          state: 'has',
          off: notRun,
          look: notRun ? (notRun.why === 'untrusted' ? 'waiting' : 'off') : undefined,
          file: at.file,
          removable: removable.length > 0,
          keeps: own.find((m) => isOwn(m) && !m.removable)?.file ?? null,
          partlyRead: loadout.unreadable?.[agent.id]?.includes('hook') ?? false,
          copies: own.filter((m) => m.file === at.file).length,
          sameFile: [...new Set(sameFile)],
          offToo: off.filter((a) => hidden.some((h) => h.cli === a.id && rowKey(h) === key && realFile[h.file] === realFile[at.file])).map((a) => a.name),
        }
      }
      if (first.project) return { ...base, state: 'notRead', title: 'set up for another agent in this project' }
      if (!loadout.events[agent.id]?.includes(first.event)) return { ...base, state: 'notRead', title: 'no such event' }
      if (cell.state === 'unknown') return { ...base, state: 'unknown' }
      // Winch copies hooks into Claude Code only (HK1).
      const target = agent.id === 'claude' && isOwn(first) ? loadout.folders.find((f) => f.kind === 'hook' && f.ownedBy === agent.id && f.copyTarget) : undefined
      return { ...base, state: 'missing', copyTo: target?.path ?? null, copyDrops: target && first.async ? 'async' : null }
    })
    return {
      key,
      name: hookName(first),
      event: first.event,
      matcher: first.matcher || null,
      command: first.command,
      hides: first.hides ?? [],
      owner: first.owner,
      project: first.project,
      readOnly,
      file: first.file,
      offHas,
      missingScripts: first.dead ? first.paths : [],
      slots: slots.map((slot) => ({ ...slot, toggle: toggleOf(slot, slots, readOnly, offHas) })),
      members,
      realFile,
      hash: first.hash,
      countShared: (counted.get(first.hash)?.length ?? 0) > 1 && members.some((m) => m.cliCells[m.cli]?.state === 'counted'),
    }
  })
  return rows.toSorted((a, b) => place(a.event) - place(b.event) || (place(a.event) === order.length ? a.event.localeCompare(b.event, 'en') : 0))
}

export const CONFIG_READ_ONLY = "Read-only: Winch does not change Codex's config.toml"

function toggleOf(slot: Omit<HookSlot, 'toggle'>, slots: Omit<HookSlot, 'toggle'>[], readOnly: HookRow['readOnly'], offHas: boolean): Toggle {
  if (readOnly === 'plugin' || readOnly === 'project') return { does: 'none', why: `Read-only: it belongs to a ${readOnly}` }
  if (slot.state === 'unknown' || slot.state === 'notRead') return { does: 'none', why: 'Some of its hook files could not be read' }
  if (slot.state === 'missing') return slot.copyTo ? { does: 'copy' } : { does: 'none', why: `Winch does not add hooks to ${slot.agent.name}` }
  if (!slot.removable) return { does: 'none', why: CONFIG_READ_ONLY }
  // AT3 and AT6: the last agent that has it, and a click that takes more than one, ask first.
  if (slot.sameFile.length > 0) return { does: 'ask', agents: [slot.agent.id, ...slot.sameFile], why: 'another agent reads the same file' }
  if (slot.offToo.length > 0) return { does: 'ask', agents: [slot.agent.id], why: `${slot.offToo.join(', ')}, turned off in Winch, reads the same file` }
  if (slot.copies > 1) return { does: 'ask', agents: [slot.agent.id], why: `${slot.copies} copies go` }
  if (slot.partlyRead && !slot.keeps) return { does: 'ask', agents: [slot.agent.id], why: 'some of its hook files could not be read' }
  if (slot.keeps) return { does: 'remove', why: 'it stays in config.toml, which Winch does not change' }
  if (slots.filter(holds).length === 1) {
    return { does: 'ask', agents: [slot.agent.id], why: slots.some((s) => s.state === 'unknown') ? 'no other agent is known to have it' : offHas ? 'no other agent that is on has it' : 'no other agent has it' }
  }
  return slot.agent.id === 'claude' ? { does: 'remove' } : { does: 'remove', why: `only Undo brings it back, Winch does not add hooks to ${slot.agent.name}` }
}

// The ids a removal names. One hook that two agents read from one file is named once: it goes once.
export function idsOf(row: HookRow, agents: string[]): string[] {
  const byPlace = new Map<string, string>()
  for (const m of row.members) {
    const place = JSON.stringify([row.realFile[m.file] ?? m.file, m.matcher])
    if (m.removable && agents.includes(m.cli) && !byPlace.has(place)) byPlace.set(place, m.id)
  }
  return [...byPlace.values()]
}

// "PreToolUse for Edit": what a dialog calls the place a hook runs at.
export const whenText = (row: HookRow) => (row.matcher ? `${row.event} for ${row.matcher}` : row.event)

export interface Removal {
  row: HookRow
  slot: HookSlot
}
// What a Remove dialog lists: the hooks that go, by the file that loses them.
export const removalsByFile = (going: Removal[]): [string, Removal[]][] => [...Map.groupBy(going, ({ slot }) => slot.file!)]
export const runsText = ({ row, slot }: Removal) =>
  `Runs on ${row.event}${row.matcher ? `, for ${row.matcher}` : ''}${slot.copies > 1 ? ` · written ${slot.copies} times` : ''}`

const NAME_LENGTH = 60
// The hooks a write is about, for its toast.
export function hookNames(rows: HookRow[]): string {
  const names = rows.slice(0, 3).map(({ name }) => (name.length > NAME_LENGTH ? `${name.slice(0, NAME_LENGTH - 1)}…` : name))
  return names.join(', ') + (rows.length > 3 ? ` and ${rows.length - 3} more` : '')
}

type Counted = Extract<HookCell, { state: 'counted' }>
export const countedCell = (row: HookRow): Counted | null => row.slots.filter(holds).map((s) => s.cell).find((c) => c.state === 'counted') ?? null
// A hook too new to say "0 runs" of, as its row in the list says "Added recently".
export const isNew = (cell: HookCell) => cell.state === 'counted' && cell.runs === 0 && Boolean(cell.note)
export const weekRuns = (row: HookRow) => countedCell(row)?.last7Days.reduce((sum, d) => sum + d.runs, 0) ?? 0
export const weekErrors = (row: HookRow) => countedCell(row)?.errorsLast7Days ?? 0

export function lastRun(row: HookRow, now: Date): LastUsed {
  const cells = row.slots.filter(holds).map(({ cell }): ItemCell => (cell.state === 'counted' ? { state: 'counted', sessions: cell.runs, days: [], last: cell.last, note: cell.note } : cell))
  return lastSeen(cells, now)
}

// The agents that have the hook and do not run it.
export const offSlots = (row: HookRow) => row.slots.filter((s) => s.off)
// Why an agent does not run a hook it has.
export function whyOff(agent: string, { why, file, runsIn = [] }: HookOff, short: (path: string) => string): string {
  if (why === 'untrusted') return `${agent} does not run it until you review it with /hooks in ${agent}`
  if (why === 'hook') return `Turned off in ${agent}, in ${short(file)}`
  return `Every ${agent} hook is turned off in ${short(file)}${runsIn.length > 0 ? `, but not in ${new Intl.ListFormat('en', { type: 'conjunction' }).format(runsIn.map(short))}` : ''}`
}

function matches(row: HookRow, filter: HookFilter, now: Date): boolean {
  switch (filter.kind) {
    case 'all':
      return true
    case 'errors':
      return weekErrors(row) > 0
    case 'scriptMissing':
      return row.missingScripts.length > 0
    case 'notRunning':
      return offSlots(row).length > 0
    case 'event':
      return row.event === filter.event
    default:
      return lastRun(row, now).state === filter.kind
  }
}

export function countHooks(rows: HookRow[], now: Date) {
  const count = (kind: Exclude<HookFilter['kind'], 'event'>) => rows.filter((r) => matches(r, { kind }, now)).length
  return {
    global: rows.filter((r) => hookSource(r) === 'global').length,
    errors: count('errors'),
    scriptMissing: count('scriptMissing'),
    notRunning: count('notRunning'),
    neverRan: count('neverRan'),
    addedRecently: count('addedRecently'),
    events: [...Map.groupBy(rows, (r) => r.event)].map(([event, own]) => ({ event, count: own.length })),
  }
}

// The figure over the list. Null, not 0, when hooks that could be behind it were not all read, or when it stands on the
// logs and nothing was measured. Only Claude Code's runs are counted, so another agent's hooks change no figure of runs.
export function knownCount(kind: Exclude<HookFilter['kind'], 'all' | 'event'>, count: number, rows: HookRow[], unreadable: LoadoutRows['unreadable'] = {}): number | null {
  const unread = Object.keys(unreadable).filter((id) => unreadable[id].includes('hook'))
  if (kind === 'scriptMissing' || kind === 'notRunning') return count === 0 && unread.length > 0 ? null : count
  return measuredCount(count, rows.flatMap((r) => r.slots.filter(holds).map((s) => s.cell)), unread.includes('claude'))
}

export const hookSource = (row: HookRow): Source => (row.readOnly === 'plugin' ? 'plugin' : row.project ? 'project' : 'global')
// Some agent's hook can go from the row.
export const canRemoveHook = (row: HookRow) => row.slots.some((s) => holds(s) && s.toggle.does !== 'none')

export function filterHooks(rows: HookRow[], filter: HookFilter, query: string, now: Date): HookRow[] {
  const q = query.trim().toLowerCase()
  return rows.filter(
    (r) => matches(r, filter, now) && (!q || [r.name, r.command, r.event, r.matcher ?? '', r.owner, r.project ?? ''].some((t) => t.toLowerCase().includes(q))),
  )
}

// What `Remove N hooks…` takes: the hooks with a missing script that Winch may edit.
export const removableDead = (rows: HookRow[]) => rows.filter((r) => r.missingScripts.length > 0 && !r.readOnly)

const CHART_HEIGHT = 56
// The bars of the 7-day chart in pixels; an error is never too small to see.
export function weekBars(days: HookDay[]) {
  const max = Math.max(1, ...days.map((d) => d.runs))
  return days.map((d) => {
    const total = d.runs === 0 ? 0 : Math.max(2, Math.round((d.runs / max) * CHART_HEIGHT))
    const errors = d.errors === 0 ? 0 : Math.min(total, Math.max(3, Math.round((d.errors / max) * CHART_HEIGHT)))
    const label = new Date(d.day).toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' })
    return { ...d, label, errorPx: errors, okPx: total - errors }
  })
}
