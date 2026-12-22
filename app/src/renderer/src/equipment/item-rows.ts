// Turns `loadout.rows` into the rows of an equipment page. Pure: who has an item, who reads it through another agent's
// folder, where a copy goes and who loses it on a removal follow the readers map (docs/internals/inventory.md).
import type { Folder, InventoryItem, ItemCell, ItemKind, LoadoutRows, RegistryAgent } from '../../../shared/wire'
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
  writeId: string | null // the member a write names; Copy takes this one
  copyFrom: string | null // its path, when the row holds more than one copy
  members: Member[]
  slots: Slot[]
}

export type Filter =
  | { kind: 'all' | 'notInEvery' | 'neverRan' | 'ran' | 'addedRecently' }
  | { kind: 'missingIn'; agent: string }

export interface Sort {
  by: 'name' | 'lastUsed'
  dir: 'asc' | 'desc'
}

export interface LastUsed {
  state: 'ran' | 'neverRan' | 'addedRecently' | 'unmeasurable' | 'scanning'
  day: string | null
  label: string
}

// The core's rule for a name it can write (`validName`, core/internal/mutate/items.go).
const WRITABLE_NAME = /^[a-z0-9][a-z0-9-]{0,63}$/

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
}

export function allCopies(loadout: LoadoutRows): Copies {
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
  return { members, on, folders: new Set(loadout.folders.flatMap((f) => (f.trail ?? [f.realPath]).flatMap(withParents))) }
}

// The path and every folder around it.
function withParents(path: string): string[] {
  const out = [path]
  for (let at = path.lastIndexOf('/'); at > 0; at = path.lastIndexOf('/', at - 1)) out.push(path.slice(0, at))
  return out
}

// The core's cells say `scanning` until a scan has finished, also after one failed, so the caller says which it is.
export function buildItemRows(loadout: LoadoutRows, registry: RegistryAgent[], kind: ItemKind, scanFailed = false): ItemRow[] {
  const agents = agentsOnMac(loadout, registry, kind)
  const folders = loadout.folders.filter((f) => f.kind === kind)
  const items = new Map([...loadout.items, ...loadout.extraItems].map((i) => [i.id, i]))
  const copies = allCopies(loadout)
  // Two copies can share a name; the one whose folder has that name too is the likelier original.
  const sourceOf = (members: Member[]): Member | undefined => {
    const writable = members.filter((m) => m.writable)
    return writable.find((m) => items.get(m.id)!.entry.replace(kind === 'agent' ? /\.(md|toml)$/ : '', '') === m.name) ?? writable[0]
  }
  // Why the core would refuse to copy the item to that agent, or what it would write that the agent ignores. `gone` is a
  // path that is free by then.
  const refusal = (from: InventoryItem, agent: RegistryAgent, target: Folder, gone?: string): string | null => {
    const name = kind === 'skill' ? from.entry : from.name
    if (!WRITABLE_NAME.test(name)) return 'cannot be copied: its name may hold only lowercase letters, numbers and dashes'
    const format = kind === 'agent' ? SUBAGENT_FILE[agent.id] : undefined
    // Codex ignores a subagent file with a blank description, and the core would write one (codex-rs/agent-roles).
    if (format && !from.description.trim()) return 'cannot be copied: it has no description'
    const entry = format ? `${name}.${format.ext}` : name
    const taken = [...items.values()].find((i) => i.folder === target.path && i.entry.toLowerCase() === entry && i.path !== gone)
    return taken ? `cannot be copied: a ${format ? 'file' : 'folder'} named ${entry} already holds ${taken.name}` : null
  }
  const byKey = Map.groupBy(copies.members.filter((m) => items.get(m.id)!.kind === kind), (m) => m.key)

  return [...byKey].map(([key, members]) => {
    const source = sourceOf(members)
    const first = items.get((source ?? members[0]).id)!
    const readOnly = source ? null : first.scope === 'project' ? 'project' : 'plugin'
    const lacks = (id: string) => !members.some((m) => m.readers.includes(id))

    const slots = agents.map((agent): Omit<Slot, 'toggle'> => {
      const reported = first.cliCells[agent.id] ?? { state: 'missing' }
      const cell: ItemCell = scanFailed && reported.state === 'scanning' ? { state: 'unmeasurable', reason: 'The logs could not be scanned' } : reported
      const read = members.filter((m) => m.readers.includes(agent.id))
      const base = { agent, cell, folders: [], copyTo: null, copyBlocked: null, alsoReads: [], copyDrops: null }
      if (read.length > 0) {
        const folderOf = (m: Member) => items.get(m.id)!.folder
        const own = read.some((m) => folders.find((f) => f.path === folderOf(m))?.ownedBy === agent.id)
        return { ...base, state: own ? 'has' : 'via', folders: read.length === 1 ? [folderOf(read[0])] : read.map((m) => m.path) }
      }
      if (cell.state === 'unknown') return { ...base, state: 'unknown' }
      if (first.scope === 'project') return { ...base, state: 'notRead' }
      const target = folders.find((f) => f.ownedBy === agent.id && f.copyTarget)
      if (readOnly || !target) return { ...base, state: 'missing' }
      const copyBlocked = refusal(first, agent, target)
      if (copyBlocked) return { ...base, state: 'missing', copyBlocked }
      const alsoReads = agents.filter((a) => a.id !== agent.id && target.readBy.includes(a.id) && lacks(a.id)).map((a) => a.name)
      return { ...base, state: 'missing', copyTo: target.path, alsoReads, copyDrops: kind === 'agent' ? (SUBAGENT_FILE[agent.id]?.drops ?? null) : null }
    })

    const row: Omit<ItemRow, 'slots'> = {
      key,
      name: first.name,
      description: first.description,
      project: first.project,
      owner: first.owner,
      readOnly,
      writeId: source?.id ?? null,
      copyFrom: source && members.filter((m) => m.writable).length > 1 ? source.path : null,
      members,
    }
    // Off and on again does not give a subagent's own file back: the copy is made of the file another agent still has.
    const onAgain = ({ agent }: PlainSlot): string => {
      const from = sourceOf(members.filter((m) => !m.readers.includes(agent.id)))
      const target = folders.find((f) => f.ownedBy === agent.id && f.copyTarget)
      const gone = members.find((m) => m.readers.includes(agent.id))?.path
      if (!from || !target || refusal(items.get(from.id)!, agent, target, gone)) return 'only Undo brings it back'
      return `turning it on again copies ${agents.find((a) => from.readers.includes(a.id))?.name ?? 'another agent'}'s version`
    }
    return {
      ...row,
      slots: slots.map((slot) => {
        const toggle = toggleOf({ ...row, slots }, slot, copies)
        return { ...slot, toggle: kind === 'agent' && toggle.does === 'remove' ? { ...toggle, why: onAgain(slot) } : toggle }
      }),
    }
  })
}

type PlainSlot = Omit<Slot, 'toggle'>
type PlainRow = Omit<ItemRow, 'slots'> & { slots: PlainSlot[] }

function toggleOf(row: PlainRow, slot: PlainSlot, copies: Copies): Toggle {
  if (row.readOnly) return { does: 'none', why: `Read-only: it belongs to a ${row.readOnly}` }
  if (slot.state === 'unknown' || slot.state === 'notRead') return { does: 'none', why: 'Some of its files could not be read' }
  if (slot.state === 'missing') return slot.copyTo ? { does: 'copy' } : { does: 'none', why: slot.copyBlocked ?? 'cannot be copied' }
  const plan = planRemoval(row, copies, [slot.agent.id])
  if (plan.blocked) return { does: 'none', why: `Cannot be removed: ${plan.blocked}` }
  const ask = (why: string): Toggle => ({ does: 'ask', agents: plan.agents, why })
  const others = row.slots.filter((s) => s.agent.id !== slot.agent.id && plan.agents.includes(s.agent.id)).map((s) => s.agent.name)
  if (others.length > 0) return ask(`${names.format(others)} ${others.length === 1 ? 'loses' : 'lose'} it too`)
  if (plan.also.length > 0) return ask(plan.also.length > 2 ? `${plan.also.length} others go too` : `${names.format(plan.also)} ${plan.also.length === 1 ? 'goes' : 'go'} too`)
  if (row.slots.filter(holds).length === 1) {
    return ask(row.slots.some((s) => s.state === 'unknown') ? 'no other agent is known to have it' : 'no other agent has it')
  }
  if (plan.paths.length > 1) return ask(`${plan.paths.length} copies go`)
  return { does: 'remove' }
}

const names = new Intl.ListFormat('en', { type: 'conjunction' })

export const holds = (slot: Pick<Slot, 'state'>) => slot.state === 'has' || slot.state === 'via'

const DAY_MS = 86_400_000

// The logs' days are UTC dates, so "today" is the UTC date too (docs/internals/inventory.md, CLI cells).
export function lastUsed(row: ItemRow, now: Date): LastUsed {
  const cells = row.slots.filter(holds).map((s) => s.cell)
  if (cells.some((c) => c.state === 'scanning')) return { state: 'scanning', day: null, label: 'Scanning…' }
  const counted = cells.filter((c) => c.state === 'counted')
  if (counted.length === 0) return { state: 'unmeasurable', day: null, label: 'Unmeasurable' }
  const day = counted.map((c) => c.last).filter((d) => d !== null).sort().at(-1)
  if (day) {
    const age = Math.round((Date.parse(now.toISOString().slice(0, 10)) - Date.parse(day.slice(0, 10))) / DAY_MS)
    return { state: 'ran', day, label: age <= 0 ? 'Today' : age === 1 ? 'Yesterday' : `${age} days ago` }
  }
  if (counted.some((c) => c.sessions > 0)) return { state: 'ran', day: null, label: 'Ran' }
  if (counted.some((c) => c.note)) return { state: 'addedRecently', day: null, label: 'Added recently' }
  return { state: 'neverRan', day: null, label: 'Never ran' }
}

const matches = (row: ItemRow, filter: Filter, now: Date): boolean => {
  switch (filter.kind) {
    case 'all':
      return true
    case 'notInEvery':
      return row.slots.some((s) => s.state === 'missing')
    case 'missingIn':
      return row.slots.some((s) => s.state === 'missing' && s.agent.id === filter.agent)
    default:
      return lastUsed(row, now).state === filter.kind
  }
}

export function countFilters(rows: ItemRow[], now: Date) {
  const count = (filter: Filter) => rows.filter((r) => matches(r, filter, now)).length
  return {
    all: rows.length,
    // A project's item belongs to that project's agent alone, so it says nothing about how alike the agents are.
    comparable: rows.filter((r) => !r.project).length,
    inEvery: rows.filter((r) => !r.project && r.slots.every(holds)).length,
    notInEvery: count({ kind: 'notInEvery' }),
    neverRan: count({ kind: 'neverRan' }),
    ran: count({ kind: 'ran' }),
    addedRecently: count({ kind: 'addedRecently' }),
    missingIn: Object.fromEntries((rows[0]?.slots ?? []).map(({ agent }) => [agent.id, count({ kind: 'missingIn', agent: agent.id })])),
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
  const day = new Map(rows.map((r) => [r.key, lastUsed(r, now).day ?? '']))
  return rows.toSorted((a, b) => sign * day.get(a.key)!.localeCompare(day.get(b.key)!) || byName(a, b))
}

export interface RemovalPlan {
  agents: string[] // the agents asked for, and every agent that reads one of the same files
  paths: string[] // every folder, file and link that goes
  lost: string[] // agents that no longer have the item
  stillHave: string[] // agents that keep it
  also: string[] // the other rows that lose a copy, because it stands on one that goes: by name, with the kind when it is another
  blocked: string | null // why the core would refuse
}

// What `loadout.removeFrom` does for these agents, worked out as the core does (member-removal.go): removing a copy takes
// what is at its place, a link or the folder itself, and every copy in any row that stands on that place goes too. Every
// agent that reads one of them has to be named. `removal-plan.test.ts` holds it to the core's answers.
export function planRemoval(row: PlainRow, copies: Copies, agentIds: string[]): RemovalPlan {
  const agents = new Set(agentIds)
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
      lost,
      stillHave: row.slots.filter((s) => holds(s) && !lost.includes(s.agent.id)).map((s) => s.agent.id),
      also: [...new Set(going.filter((m) => m.key !== row.key).map(named))],
      blocked,
    })
    const kept = going.find((m) => !m.writable)
    if (kept) return plan(kept.scope === 'project' ? 'a project uses it too' : 'a plugin provides it')
    if (going.some((m) => copies.folders.has(m.trail[0]))) return plan('a whole folder of an agent is reached through it')
    const more = going.flatMap((m) => m.readers).filter((r) => !agents.has(r))
    if (more.length === 0) return plan(null)
    const other = more.find((r) => !row.members.some((m) => m.readers.includes(r)))
    if (other) return plan(`another agent reads it as ${named(going.find((m) => m.readers.includes(other))!)}`)
    for (const r of more) agents.add(r)
  }
}

export function shortPath(path: string, home: string | null): string {
  return home && path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path
}
