// Turns `loadout.rows` into the rows of an equipment page. Pure: who has an item, who reads it through another agent's
// folder, where a copy goes and who loses it on a removal follow the readers map (docs/internals/inventory.md).
import type { InventoryItem, ItemCell, ItemKind, LoadoutRows, RegistryAgent } from '../../../shared/wire'

export type SlotState =
  | 'has'
  | 'via' // reads it only through another agent's folder
  | 'missing'
  | 'unknown' // the agent's folder could not be read
  | 'notRead' // a project item: Winch does not read this agent's project folders

export interface Slot {
  agent: RegistryAgent
  state: SlotState
  cell: ItemCell
  folder: string | null // where the agent reads it
  copyTo: string | null // the folder a copy would go into; null when no copy can be made
  alsoReads: string[] // names of other agents without the item that read that folder too
  removable: boolean
}

export interface ItemRow {
  key: string
  name: string
  description: string
  project: string | null
  owner: string
  readOnly: 'plugin' | 'project' | null
  copyId: string | null
  members: { id: string; readers: string[] }[]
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

// An agent is on this Mac when the core lists a folder of its own; the registry alone names every agent Winch knows.
export function agentsOnMac(loadout: LoadoutRows, registry: RegistryAgent[], kind: ItemKind): RegistryAgent[] {
  return registry.filter((a) => a.supports[kind] && loadout.folders.some((f) => f.kind === kind && f.ownedBy === a.id && f.copyTarget))
}

export function buildItemRows(loadout: LoadoutRows, registry: RegistryAgent[], kind: ItemKind): ItemRow[] {
  const agents = agentsOnMac(loadout, registry, kind)
  const folders = loadout.folders.filter((f) => f.kind === kind)
  const shared = new Set(loadout.extraItems.map((i) => i.id))
  const readersOf = (item: InventoryItem): string[] => {
    const real = folders.find((f) => f.path === item.folder)?.realPath
    const same = folders.filter((f) => f.path === item.folder || f.realPath === real)
    return [...new Set(same.flatMap((f) => f.readBy))]
  }
  // `~/.agents/skills` items say removable: false for older callers, yet removeFrom takes them (core-protocol.md).
  const writable = (item: InventoryItem) => item.removable || shared.has(item.id)

  const byKey = new Map<string, InventoryItem[]>()
  for (const item of [...loadout.items, ...loadout.extraItems]) {
    if (item.kind === kind) byKey.set(item.key, [...(byKey.get(item.key) ?? []), item])
  }

  return [...byKey].map(([key, items]) => {
    const members = items.map((item) => ({ item, readers: readersOf(item) }))
    const first = items.find(writable) ?? items[0]
    const readOnly = items.some(writable) ? null : first.scope === 'project' ? 'project' : 'plugin'
    const lacks = (id: string) => !members.some((m) => m.readers.includes(id))

    const slots = agents.map((agent): Slot => {
      const cell = first.cliCells[agent.id] ?? { state: 'missing' }
      const read = members.filter((m) => m.readers.includes(agent.id))
      const base = { agent, cell, folder: null, copyTo: null, alsoReads: [], removable: false }
      if (read.length > 0) {
        const ownerOf = (m: (typeof read)[number]) => folders.find((f) => f.path === m.item.folder)?.ownedBy
        const own = read.find((m) => ownerOf(m) === agent.id)
        return {
          ...base,
          state: own ? 'has' : 'via',
          folder: (own ?? read[0]).item.folder,
          removable: read.every((m) => writable(m.item)),
        }
      }
      if (cell.state === 'unknown') return { ...base, state: 'unknown' }
      if (first.scope === 'project') return { ...base, state: 'notRead' }
      const target = readOnly ? undefined : folders.find((f) => f.ownedBy === agent.id && f.copyTarget)
      const alsoReads = agents.filter((a) => a.id !== agent.id && target?.readBy.includes(a.id) && lacks(a.id)).map((a) => a.name)
      return { ...base, state: 'missing', copyTo: target?.path ?? null, alsoReads }
    })

    return {
      key,
      name: first.name,
      description: first.description,
      project: first.project,
      owner: first.owner,
      readOnly,
      copyId: readOnly ? null : first.id,
      members: members.map((m) => ({ id: m.item.id, readers: m.readers })),
      slots,
    }
  })
}

export const holds = (slot: Slot) => slot.state === 'has' || slot.state === 'via'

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
    inEvery: rows.filter((r) => r.slots.every(holds)).length,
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

// Who no longer has the item once every file the named agents read is gone.
export function losers(row: ItemRow, agentIds: string[]): string[] {
  const stays = row.members.filter((m) => !m.readers.some((r) => agentIds.includes(r)))
  return row.slots.filter((s) => holds(s) && !stays.some((m) => m.readers.includes(s.agent.id))).map((s) => s.agent.id)
}

// The core reports no home folder; an agent's default root (`<home>/.claude`) gives it.
export function shortPath(path: string, roots: Record<string, string>): string {
  for (const [id, root] of Object.entries(roots)) {
    const home = root.endsWith(`/.${id}`) ? root.slice(0, -id.length - 2) : ''
    if (home && path.startsWith(`${home}/`)) return `~${path.slice(home.length)}`
  }
  return path
}
