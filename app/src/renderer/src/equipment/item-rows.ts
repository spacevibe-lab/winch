// Turns `loadout.rows` into the rows of an equipment page. Pure: who has an item, who reads it through another agent's
// folder, where a copy goes and who loses it on a removal follow the readers map (docs/internals/inventory.md).
import type { InventoryItem, ItemCell, ItemKind, LoadoutRows, RegistryAgent } from '../../../shared/wire'
import type { Rows } from '../switched-off'
import { KIND_WORDS } from './kind-words'

export type SlotState =
  | 'has'
  | 'via' // reads it only through another agent's folder
  | 'missing'
  | 'unknown' // some of the agent's files could not be read, so it may have the item
  | 'notRead' // a project item: Winch does not read this agent's project folders

// What a click on an agent's logo does. `remove` acts at once, and `why` says what to know first; `ask` opens the Remove
// dialog with `agents` ticked, because more goes than the one logo says; `none` is not a control, and says why.
export type Toggle =
  | { does: 'copy' }
  | { does: 'remove'; why?: string }
  | { does: 'ask'; agents: string[]; why: string }
  | { does: 'none'; why: string }

export interface Slot {
  agent: RegistryAgent
  state: SlotState
  cell: ItemCell
  partlyRead: boolean // some of the agent's files could not be read, so it may have a copy that is not listed
  folders: string[] // where the agent reads it; the item's own path when it reads more than one copy
  copyTo: string | null // the folder a copy would go into; null when no copy can be made
  copyBlocked: string | null // why a missing item cannot be copied, when the reason is not `readOnly`
  alsoReads: string[] // names of other agents without the item that read that folder too
  copyDrops: string | null // fields a copy leaves out, as examples; null when a copy keeps everything
  toggle: Toggle
}

// One copy on disk (or one link to it), with the agents that read it.
export interface Member {
  id: string
  key: string
  kind: ItemKind
  name: string
  path: string
  trail: string[] // what it stands on, its own place first: removing one of these, or a folder around it, breaks it
  writable: boolean
  scope: 'global' | 'project'
  readers: string[]
}

export interface ItemRow {
  key: string
  name: string
  description: string
  project: string | null
  owner: string
  readOnly: 'plugin' | 'project' | null
  writeId: string | null // the member a write names; Add takes this one
  copyFrom: string | null // its path, when the row holds more than one copy
  members: Member[]
  slots: Slot[] // in the registry's order, the same in every row
}

export type Source = 'global' | 'project' | 'plugin'

export type Filter =
  | { kind: 'all' | 'neverRan' | 'addedRecently' }
  | { kind: 'missingIn'; agent: string }
  | { kind: 'from'; source: Source }

export type Sort = { dir: 'asc' | 'desc' } & { by: 'name' | 'lastUsed' | 'sessions' }

// How many of the global items one agent lacks.
export interface AgentCount {
  agent: RegistryAgent
  missing: number
  copyable: number // of the missing ones, those a click can copy to it
  unknown: number // those it may have, because some of its files could not be read
}

export interface Group {
  id: 'missing' | 'unknown' | 'every' | 'readOnly'
  title: string
  rows: ItemRow[]
}

export interface LastUsed {
  state: 'ran' | 'neverRan' | 'addedRecently' | 'unmeasurable' | 'scanning'
  day: string | null
  label: string
  why?: string // of an unmeasurable one, when a log that could not be read is the reason
}

// The core's rule for a name it can write (`validName`, core/internal/mutate/items.go): why it would refuse this one.
function nameBlocked(name: string): string | null {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(name)) return 'its name may hold only lowercase letters, numbers and dashes, and not start with a dash'
  return name.length > 64 ? 'its name is longer than 64 characters' : null
}

// A copied subagent is written anew in the format of the agent that gets it, with its name, description and instructions
// only (SA1; `agentText`, core/internal/mutate/text.go). `drops` names fields the other agent's format has besides those.
const SUBAGENT_FILE: Record<string, { ext: string; drops: string }> = {
  claude: { ext: 'md', drops: 'model and sandbox mode' },
  codex: { ext: 'toml', drops: 'tools and model' },
}

// An agent is on this Mac when the core lists a folder of its own, or says it could not read the agent's folders; the
// registry alone names every agent Winch knows.
export function agentsOnMac(loadout: LoadoutRows, registry: RegistryAgent[], kind: ItemKind): RegistryAgent[] {
  return registry.filter(
    (a) =>
      a.supports[kind] &&
      (loadout.folders.some((f) => f.kind === kind && f.ownedBy === a.id && f.copyTarget) ||
        [...loadout.items, ...loadout.extraItems].some((i) => i.kind === kind && i.cliCells[a.id]?.state === 'unknown')),
  )
}

// Every copy of every kind (a subagent can be a link into a skill), and what stands on each path: a removal can reach a
// copy listed under another name, or a whole folder.
export interface Copies {
  members: Member[]
  on: Map<string, Member[]> // by a path: the copies that break without it
  folders: Set<string> // the paths some agent's whole folder needs
  off: Map<string, string> // the names of the agents that are turned off, by id
}

export function allCopies(loadout: Rows): Copies {
  const readers = new Map<string, string[]>()
  const readersOf = (item: InventoryItem) => {
    const id = `${item.kind}:${item.folder}`
    if (!readers.has(id)) {
      const folders = loadout.folders.filter((f) => f.kind === item.kind)
      const real = folders.find((f) => f.path === item.folder)?.realPath
      readers.set(id, [...new Set(folders.filter((f) => f.path === item.folder || f.realPath === real).flatMap((f) => f.readBy))])
    }
    return readers.get(id)!
  }
  const shared = new Set(loadout.extraItems.map((i) => i.id))
  const members = [...loadout.items, ...loadout.extraItems].map((item): Member => ({
    id: item.id,
    key: item.key,
    kind: item.kind,
    name: item.name,
    path: item.path,
    trail: item.trail ?? [item.realPath],
    // `~/.agents/skills` items say removable: false for older callers, yet removeFrom takes them (core-protocol.md).
    writable: item.removable || shared.has(item.id),
    scope: item.scope,
    readers: readersOf(item),
  }))
  const on = new Map<string, Member[]>()
  for (const m of members) {
    for (const path of new Set(m.trail.flatMap(withParents))) {
      const there = on.get(path)
      if (there) there.push(m)
      else on.set(path, [m])
    }
  }
  const off = new Map((loadout.off ?? []).map((a) => [a.id, a.name]))
  return { members, on, folders: new Set(loadout.folders.flatMap((f) => (f.trail ?? [f.realPath]).flatMap(withParents))), off }
}

// The path and every folder around it.
function withParents(path: string): string[] {
  const out = [path]
  for (let at = path.lastIndexOf('/'); at > 0; at = path.lastIndexOf('/', at - 1)) out.push(path.slice(0, at))
  return out
}

// The core's cells say `scanning` until a scan has finished, also after one failed, so the caller says which it is.
export function buildItemRows(loadout: Rows, registry: RegistryAgent[], kind: ItemKind, scanFailed = false): ItemRow[] {
  const agents = agentsOnMac(loadout, registry, kind)
  const folders = loadout.folders.filter((f) => f.kind === kind)
  const items = new Map([...loadout.items, ...loadout.extraItems].map((i) => [i.id, i]))
  const copies = allCopies(loadout)
  const byKey = Map.groupBy(copies.members.filter((m) => items.get(m.id)!.kind === kind), (m) => m.key)
  // A copy that only agents turned off read is in no row, but still counts for what a write would do.
  const shows = (m: Member) => m.readers.length === 0 || m.readers.some((id) => !copies.off.has(id))

  return [...byKey].filter(([, every]) => every.some(shows)).map(([key, every]) => {
    const members = every.filter(shows)
    // Two copies can share a name; the one whose folder has that name too is the likelier original.
    const writable = members.filter((m) => m.writable)
    const source = writable.find((m) => items.get(m.id)!.entry.replace(kind === 'agent' ? /\.(md|toml)$/ : '', '') === m.name) ?? writable[0]
    const first = items.get((source ?? members[0]).id)!
    const readOnly = source ? null : first.scope === 'project' ? 'project' : 'plugin'
    const copyName = kind === 'skill' ? first.entry : first.name
    const lacks = (id: string) => !every.some((m) => m.readers.includes(id))

    const slots = agents.map((agent): Omit<Slot, 'toggle'> => {
      const reported = first.cliCells[agent.id] ?? { state: 'missing' }
      const cell: ItemCell = scanFailed && reported.state === 'scanning' ? { state: 'unmeasurable', reason: 'The logs could not be scanned' } : reported
      const read = members.filter((m) => m.readers.includes(agent.id))
      const partlyRead = loadout.unreadable?.[agent.id]?.includes(kind) ?? false
      const base = { agent, cell, partlyRead, folders: [], copyTo: null, copyBlocked: null, alsoReads: [], copyDrops: null }
      if (read.length > 0) {
        const folderOf = (m: Member) => items.get(m.id)!.folder
        const own = read.some((m) => folders.find((f) => f.path === folderOf(m))?.ownedBy === agent.id)
        return { ...base, state: own ? 'has' : 'via', folders: read.length === 1 ? [folderOf(read[0])] : read.map((m) => m.path) }
      }
      if (cell.state === 'unknown') return { ...base, state: 'unknown' }
      if (first.scope === 'project') return { ...base, state: 'notRead' }
      const target = folders.find((f) => f.ownedBy === agent.id && f.copyTarget)
      if (readOnly || !target) return { ...base, state: 'missing' }
      const refused = nameBlocked(copyName)
      if (refused) return { ...base, state: 'missing', copyBlocked: `cannot be added: ${refused}` }
      const format = kind === 'agent' ? SUBAGENT_FILE[agent.id] : undefined
      // Codex ignores a subagent file with a blank description, and the core would write one (codex-rs/agent-roles).
      if (format && !first.description.trim()) return { ...base, state: 'missing', copyBlocked: 'cannot be added: it has no description' }
      const entry = format ? `${copyName}.${format.ext}` : copyName
      const taken = [...items.values()].find((i) => i.folder === target.path && i.entry.toLowerCase() === entry)
      if (taken) return { ...base, state: 'missing', copyBlocked: `cannot be added: a ${format ? 'file' : 'folder'} named ${entry} already holds ${taken.name}` }
      if (format && target.ignored?.some((name) => name.toLowerCase() === entry)) return { ...base, state: 'missing', copyBlocked: `cannot be added: ${agent.name} ignores the file ${entry} that is already there` }
      const alsoReads = [...agents, ...(loadout.off ?? [])].filter((a) => a.id !== agent.id && target.readBy.includes(a.id) && lacks(a.id)).map((a) => a.name)
      return { ...base, state: 'missing', copyTo: target.path, alsoReads, copyDrops: format?.drops ?? null }
    })

    const row: Omit<ItemRow, 'slots'> = {
      key,
      name: first.name,
      description: first.description,
      project: first.project,
      owner: first.owner,
      readOnly,
      writeId: source?.id ?? null,
      copyFrom: writable.length > 1 ? source.path : null,
      members,
    }
    return { ...row, slots: slots.map((slot) => ({ ...slot, toggle: toggleOf({ ...row, slots }, slot, copies) })) }
  })
}

type PlainSlot = Omit<Slot, 'toggle'>
type PlainRow = Omit<ItemRow, 'slots'> & { slots: PlainSlot[] }

function toggleOf(row: PlainRow, slot: PlainSlot, copies: Copies): Toggle {
  if (row.readOnly) return { does: 'none', why: `Read-only: it belongs to a ${row.readOnly}` }
  if (slot.state === 'unknown' || slot.state === 'notRead') return { does: 'none', why: 'Some of its files could not be read' }
  if (slot.state === 'missing') return slot.copyTo ? { does: 'copy' } : { does: 'none', why: slot.copyBlocked ?? 'cannot be added' }
  const plan = planRemoval(row, copies, [slot.agent.id])
  if (plan.blocked) return { does: 'none', why: `Cannot be removed: ${plan.blocked}` }
  const ask = (why: string): Toggle => ({ does: 'ask', agents: plan.agents, why })
  const others = row.slots.filter((s) => s.agent.id !== slot.agent.id && plan.agents.includes(s.agent.id)).map((s) => s.agent.name)
  if (others.length > 0) return ask(`${names.format(others)} ${others.length === 1 ? 'loses' : 'lose'} it too`)
  if (plan.also.length > 0) return ask(plan.also.length > 2 ? `${plan.also.length} others go too` : `${names.format(plan.also)} ${plan.also.length === 1 ? 'goes' : 'go'} too`)
  if (row.slots.filter(holds).length === 1) {
    return ask(row.slots.some((s) => s.state === 'unknown') ? 'no other agent is known to have it' : plan.stillHave.some((id) => copies.off.has(id)) ? 'no other agent that is on has it' : 'no other agent has it')
  }
  if (plan.places > 1) return ask(`${plan.places} copies go`)
  if (row.members[0].kind === 'skill') return { does: 'remove' }
  // The two agents' files of a subagent differ, and a copy is made of the one that is left.
  const left = row.slots.filter((s) => holds(s) && s.agent.id !== slot.agent.id).map((s) => s.agent.name)
  return { does: 'remove', why: `only Undo brings this version back, adding it again uses ${left.length === 1 ? left[0] : 'another agent'}'s` }
}

// Where the logos of a row stand, in pixels: `tucked` from one to the next at rest, where they overlap by 4, and `step`
// under the pointer, 6 apart for up to six agents and at least 3, clear of the "+", for more. The width is never under
// the word "Agents" of the header.
export function logoPlaces(count: number): { width: number; step: number; tucked: number } {
  const [logo, tucked, apart, least] = [24, 20, 30, 27]
  const reach = (n: number, step: number) => logo + (n - 1) * step
  const width = Math.max(reach(Math.min(count, 6), apart), reach(count, least), 56)
  return { width, step: count > 1 ? Math.min(apart, (width - logo) / (count - 1)) : 0, tucked }
}

const names = new Intl.ListFormat('en', { type: 'conjunction' })

export const holds = (slot: Pick<Slot, 'state'>) => slot.state === 'has' || slot.state === 'via'

const DAY_MS = 86_400_000

// The logs' days are UTC dates, so "today" is the UTC date too (docs/internals/inventory.md, CLI cells).
export function lastUsed(row: ItemRow, now: Date): LastUsed {
  return lastSeen(row.slots.filter(holds).map((s) => s.cell), now)
}

const ageInDays = (day: string, now: Date) => Math.round((Date.parse(now.toISOString().slice(0, 10)) - Date.parse(day.slice(0, 10))) / DAY_MS)

// "3d", "2mo", "1y": short enough to stand beside an icon on every row (LB4). The words are in the hint.
export function shortAge(day: string, now: Date): string {
  const age = ageInDays(day, now)
  return age <= 0 ? 'Today' : age < 30 ? `${age}d` : age < 365 ? `${Math.floor(age / 30)}mo` : `${Math.floor(age / 365)}y`
}

export function lastSeen(cells: ItemCell[], now: Date): LastUsed {
  if (cells.some((c) => c.state === 'scanning')) return { state: 'scanning', day: null, label: 'Scanning…' }
  const counted = cells.filter((c) => c.state === 'counted')
  // One agent's zero says nothing while the logs of another that has it could not all be read.
  const partial = cells.find((c) => c.state === 'unmeasurable' && c.partial)
  if (partial?.state === 'unmeasurable' && !counted.some((c) => c.last !== null || c.sessions > 0)) return { state: 'unmeasurable', day: null, label: 'Unmeasurable', why: partial.reason }
  if (counted.length === 0) return { state: 'unmeasurable', day: null, label: 'Unmeasurable' }
  const day = counted.map((c) => c.last).filter((d) => d !== null).sort().at(-1)
  if (day) {
    const age = ageInDays(day, now)
    return { state: 'ran', day, label: age <= 0 ? 'Today' : age === 1 ? 'Yesterday' : `${age} days ago` }
  }
  if (counted.some((c) => c.sessions > 0)) return { state: 'ran', day: null, label: 'Ran' }
  if (counted.some((c) => c.note)) return { state: 'addedRecently', day: null, label: 'Added recently' }
  return { state: 'neverRan', day: null, label: 'Never ran' }
}

// Whether some agent's copy can go; the reason when none can is the panel's to say.
export const canRemove = (row: ItemRow) => row.slots.some((s) => holds(s) && s.toggle.does !== 'none')

export const sourceOf = (row: ItemRow): Source => (row.project ? 'project' : row.readOnly === 'plugin' ? 'plugin' : 'global')

const matches = (row: ItemRow, filter: Filter, now: Date): boolean => {
  switch (filter.kind) {
    case 'all':
      return true
    case 'missingIn':
      // The rows of the group with that name: what a plugin or a project owns cannot be added, and has its own group.
      return !row.readOnly && row.slots.some((s) => s.state === 'missing' && s.agent.id === filter.agent)
    case 'from':
      return sourceOf(row) === filter.source
    default:
      return lastUsed(row, now).state === filter.kind
  }
}

export function countFilters(rows: ItemRow[], now: Date) {
  const count = (filter: Filter) => rows.filter((r) => matches(r, filter, now)).length
  // A project's item belongs to that project's agent alone, so it says nothing about how alike the agents are; nor does a
  // plugin's, which no other agent can be given.
  const comparable = rows.filter((r) => !r.project && !r.readOnly)
  return {
    neverRan: count({ kind: 'neverRan' }),
    addedRecently: count({ kind: 'addedRecently' }),
    from: { global: count({ kind: 'from', source: 'global' }), project: count({ kind: 'from', source: 'project' }), plugin: count({ kind: 'from', source: 'plugin' }) },
    agents: (rows[0]?.slots ?? []).map(({ agent }, i): AgentCount => {
      const slots = comparable.map((r) => r.slots[i])
      const missing = slots.filter((s) => s.state === 'missing')
      return {
        agent,
        missing: missing.length,
        copyable: missing.filter((s) => s.toggle.does === 'copy').length,
        unknown: slots.filter((s) => s.state === 'unknown').length,
      }
    }),
  }
}

export function filterRows(rows: ItemRow[], filter: Filter, query: string, now: Date): ItemRow[] {
  const q = query.trim().toLowerCase()
  return rows.filter(
    (r) => matches(r, filter, now) && (!q || [r.name, r.description, r.project ?? ''].some((t) => t.toLowerCase().includes(q))),
  )
}

export function sortRows(rows: ItemRow[], sort: Sort, now: Date): ItemRow[] {
  const byName = (a: ItemRow, b: ItemRow) => a.name.localeCompare(b.name, 'en') || a.key.localeCompare(b.key, 'en')
  const sign = sort.dir === 'asc' ? 1 : -1
  if (sort.by === 'name') return rows.toSorted((a, b) => sign * byName(a, b))
  if (sort.by === 'sessions') {
    const sessions = new Map(rows.map((r) => [r.key, certainSessions(r) ?? -1]))
    return rows.toSorted((a, b) => sign * (sessions.get(a.key)! - sessions.get(b.key)!) || byName(a, b))
  }
  const day = new Map(rows.map((r) => [r.key, lastUsed(r, now).day ?? '']))
  return rows.toSorted((a, b) => sign * day.get(a.key)!.localeCompare(day.get(b.key)!) || byName(a, b))
}

// The sessions that used it, over the agents that have it; null where no agent has a number.
export function measuredSessions(row: Pick<ItemRow, 'slots'>): number | null {
  const counted = row.slots.flatMap((s) => (holds(s) && s.cell.state === 'counted' ? s.cell.sessions : []))
  return counted.length > 0 ? counted.reduce((a, b) => a + b) : null
}

// Whether an agent that has the item, or may have it, could not be counted.
const leavesOut = (row: Pick<ItemRow, 'slots'>) => row.slots.some((s) => (holds(s) && s.cell.state !== 'counted') || s.state === 'unknown')

// The same, but a 0 that leaves an agent out is not known.
const certainSessions = (row: Pick<ItemRow, 'slots'>): number | null => {
  const total = measuredSessions(row)
  return total === 0 && leavesOut(row) ? null : total
}

export const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 })
export const sessionCount = (n: number) => `${n.toLocaleString('en')} session${n === 1 ? '' : 's'}`

// What the Sessions column says: a total that leaves an agent out is a lower bound ("87+").
export function sessionsShown(row: Pick<ItemRow, 'slots'>): { text: string; hint: string; muted: boolean } {
  const having = row.slots.filter((s) => holds(s) || s.state === 'unknown')
  if (having.some((s) => holds(s) && s.cell.state === 'scanning')) return { text: '…', hint: 'Scanning the session logs', muted: true }
  const say = (s: Slot) =>
    s.state === 'unknown' ? 'not known' : s.cell.state === 'counted' ? s.cell.sessions.toLocaleString('en') : `unmeasurable${s.cell.state === 'unmeasurable' && s.cell.reason ? ` (${s.cell.reason})` : ''}`
  const each = having.map((s) => `${s.agent.name} ${say(s)}`).join(', ')
  const total = certainSessions(row)
  if (total === null) return { text: 'n/a', hint: each ? `Unmeasurable: ${each}` : 'Unmeasurable', muted: true }
  const partial = leavesOut(row)
  const all = partial ? `At least ${sessionCount(total)}` : sessionCount(total)
  return { text: `${compact.format(total)}${partial ? '+' : ''}`, hint: having.length > 1 ? `${all}: ${each}` : all, muted: total === 0 }
}

// The list in the order of what there is to do: what an agent lacks comes first, what cannot be changed here comes last.
// Each group keeps the order of `rows`.
export function groupRows(rows: ItemRow[]): Group[] {
  const lacks = (r: ItemRow) => r.slots.filter((s) => s.state === 'missing')
  const groupOf = (r: ItemRow) => (r.readOnly ? 'readOnly' : lacks(r).length > 0 ? 'missing' : r.slots.every(holds) ? 'every' : 'unknown')
  const by = Map.groupBy(rows, groupOf)
  const lacking = new Set((by.get('missing') ?? []).flatMap(lacks).map((s) => s.agent.name))
  const only = rows[0]?.slots.length === 1 ? rows[0].slots[0].agent.name : null
  const titles = {
    missing: `Missing in ${lacking.size === 1 ? [...lacking][0] : 'an agent'}`,
    unknown: 'Not known for every agent',
    every: only ? `In ${only}` : 'In every agent',
    readOnly: 'From a project or plugin',
  }
  return (['missing', 'unknown', 'every', 'readOnly'] as const).flatMap((g) => (by.has(g) ? [{ id: g, title: titles[g], rows: by.get(g)! }] : []))
}

// The groups as they stand on the page while a hand is on them (`useHands`): every row keeps its place, whatever a scan or a write
// changed, because a click would land on another row than the one aimed at. `all` has the rows as they are now; one that is
// gone leaves, and a new one waits until the hand does, because it would push down the rows after it.
export function holdGroups(shown: Group[], now: Group[], all: ItemRow[]): Group[] {
  const byKey = new Map(all.map((r) => [r.key, r]))
  return shown
    .map((g) => ({ id: g.id, title: now.find((n) => n.id === g.id)?.title ?? g.title, rows: g.rows.flatMap((r) => byKey.get(r.key) ?? []) }))
    .filter((g) => g.rows.length > 0)
}

// A figure of the logs. Null, not 0, when nothing behind it was measured: the scan is running or failed, or an agent's
// files or logs could not be read.
export function measuredCount(count: number, cells: { state: string; partial?: boolean }[], unread = false): number | null {
  if (cells.some((c) => c.state === 'scanning')) return null
  return count === 0 && (unread || cells.some((c) => c.partial) || !cells.some((c) => c.state === 'counted')) ? null : count
}

export interface RemovalPlan {
  agents: string[] // the agents asked for, and every agent that reads one of the same files
  paths: string[] // every folder, file and link that goes, as each agent reads it
  places: number // how many that is on disk: a linked skills folder gives one place two paths
  lost: string[] // agents that lose every copy the core lists for them
  unsure: string[] // those of `lost` that may still have a copy where Winch could not read
  stillHave: string[] // agents that keep it, one that is turned off too: the core checks this list
  also: string[] // the other rows that lose a copy, because it stands on one that goes: by name, with the kind when it is another
  blocked: string | null // why the core would refuse
}

// What `loadout.removeFrom` does for these agents, worked out as the core does (member-removal.go): removing a copy takes
// what is at its place, a link or the folder itself, and every copy in any row that stands on that place goes too. Every
// agent that reads one of them has to be named. `removal-plan.test.ts` holds it to the core's answers.
export function planRemoval(row: PlainRow, copies: Copies, agentIds: string[]): RemovalPlan {
  const agents = new Set(agentIds)
  const own = copies.members.filter((m) => m.key === row.key)
  const named = (m: Member) => (m.kind === row.members[0].kind ? m.name : `the ${KIND_WORDS[m.kind].one} ${m.name}`)
  for (;;) {
    const chosen = row.members.filter((m) => m.readers.some((r) => agents.has(r)))
    const taken = new Set(chosen)
    for (const gone of taken) for (const m of copies.on.get(gone.trail[0]) ?? []) taken.add(m) // grows as it goes
    const going = [...taken]
    const lost = row.slots
      .filter((s) => holds(s) && row.members.every((m) => !m.readers.includes(s.agent.id) || going.some((g) => g.id === m.id)))
      .map((s) => s.agent.id)
    const plan = (blocked: string | null): RemovalPlan => ({
      agents: [...agents],
      paths: [...new Set(going.map((m) => m.path))],
      places: new Set(going.map((m) => m.trail[0])).size,
      lost,
      unsure: row.slots.filter((s) => s.partlyRead && lost.includes(s.agent.id)).map((s) => s.agent.id),
      stillHave: [
        ...row.slots.filter((s) => holds(s) && !lost.includes(s.agent.id)).map((s) => s.agent.id),
        ...[...copies.off.keys()].filter((id) => own.some((m) => m.readers.includes(id) && !taken.has(m))),
      ],
      also: [...new Set(going.filter((m) => m.key !== row.key).map(named))],
      blocked,
    })
    const kept = going.find((m) => !m.writable)
    if (kept) return plan(kept.scope === 'project' ? 'a project uses it too' : 'a plugin provides it')
    if (going.some((m) => copies.folders.has(m.trail[0]))) return plan('a whole folder of an agent is reached through it')
    const more = going.flatMap((m) => m.readers).filter((r) => !agents.has(r))
    if (more.length === 0) return plan(null)
    const off = more.find((r) => copies.off.has(r))
    if (off) return plan(`${copies.off.get(off)}, which is turned off in Winch, reads it too`)
    const other = more.find((r) => !row.members.some((m) => m.readers.includes(r)))
    if (other) return plan(`another agent reads it as ${named(going.find((m) => m.readers.includes(other))!)}`)
    for (const r of more) agents.add(r)
  }
}

export function shortPath(path: string, home: string | null): string {
  return home && path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path
}
