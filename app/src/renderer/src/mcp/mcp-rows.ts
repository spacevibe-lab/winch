// Turns the servers of `mcp.rows` into the rows of the MCP servers page (MS4). Pure.
import type { McpAgent, McpCell, McpDefinition, McpRows, McpRule, McpServer } from '../../../shared/wire'
import type { ItemCell, RegistryAgent } from '../../../shared/wire'
import { coreText } from '../core-text'
import type { ShownMcp, ShownServer } from '../switched-off'
import { holds, lastSeen, measuredCount, type LastUsed, type SlotState, type Sort, type Source, type Toggle } from '../equipment/item-rows'

export interface McpSlot {
  agent: RegistryAgent
  state: SlotState // `has` also for turned off, waiting and turned down: `look` tells them apart
  look?: 'off' | 'waiting'
  title: string
  hint?: string
  copyDrops: string | null
  toggle: Toggle
  cell: McpCell
}

export interface McpRow {
  key: string
  server: ShownServer
  name: string
  readOnly: 'plugin' | 'shared' | null
  slots: McpSlot[]
  definition: McpDefinition | null // Claude Code's when it has one, else Codex's
  differs: boolean // the two agents hold different definitions
  scriptMissing: string[]
  offIn: string[]
}

export type McpFilter = { kind: 'all' | 'runs' | 'remote' | 'local' | 'scriptMissing' | 'off' | 'neverRan' } | { kind: 'missingIn'; agent: string }

export interface LinePart {
  text: string
  warn?: boolean
  mono?: boolean
}

const NAMES: Record<McpAgent, string> = { claude: 'Claude Code', codex: 'Codex' }
const NO_SUPPORT = { skill: false, agent: false, hook: false, rule: false, logs: false, limits: false }

export const baseName = (path: string) => path.split('/').filter(Boolean).at(-1) ?? path
// A folder is named by its last part, unless another known project ends the same way.
export function projectName(path: string, known: string[], short: (path: string) => string): string {
  const name = baseName(path)
  return known.some((other) => other !== path && baseName(other) === name) ? short(path) : name
}

export const isRemote = (d: McpDefinition | null) => d !== null && (d.transport === 'http' || d.transport === 'sse' || d.transport === 'ws')

const SHARED = "a project's shared .mcp.json"
export const readOnlyWhy = (readOnly: McpRow['readOnly']) => `Add and Remove are off: it belongs to ${readOnly === 'plugin' ? 'a plugin' : SHARED}`

export const PROJECT_SERVERS = 'Winch does not read the servers a project sets for Codex'

function slotState(cell: McpCell): Pick<McpSlot, 'state' | 'look' | 'title'> {
  switch (cell.state) {
    case 'on':
      return { state: 'has', title: cell.offIn?.length ? `on, off in ${cell.offIn.map(baseName).join(', ')}` : 'on' }
    case 'off':
      return { state: 'has', look: 'off', title: 'turned off' }
    case 'rejected':
      return { state: 'has', look: 'off', title: 'turned down' }
    case 'waiting':
      return { state: 'has', look: 'waiting', title: 'waiting for approval' }
    case 'skipped':
      return { state: 'has', look: 'off', title: 'not loaded by Claude Code' }
    case 'missing':
      return { state: 'missing', title: cell.copy && !cell.copy.ok ? `missing, cannot be added: ${coreText(cell.copy.reason)}` : 'missing' }
    case 'unknown':
      return { state: 'unknown', title: 'not known, its file could not be read' }
    case 'notRead':
      return { state: 'notRead', title: PROJECT_SERVERS }
  }
}

export const argsCount = (n: number) => `${n} ${n === 1 ? 'argument' : 'arguments'} hidden`
export const hiddenCount = (n: number) => `${n} hidden ${n === 1 ? 'value' : 'values'}`

function toggleOf(slot: Omit<McpSlot, 'toggle'>, slots: Omit<McpSlot, 'toggle'>[], readOnly: McpRow['readOnly'], differs: boolean, offHas: boolean): Toggle {
  const { cell } = slot
  if (slot.state === 'notRead') return { does: 'none', why: PROJECT_SERVERS }
  if (slot.state === 'unknown') return { does: 'none', why: 'Its file could not be read' }
  if (slot.state === 'missing') {
    if (cell.copy?.ok) return { does: 'copy' }
    return { does: 'none', why: cell.copy ? coreText(cell.copy.reason) : readOnly ? 'Winch does not add plugin or shared project servers to another agent' : 'Winch cannot add it' }
  }
  // A click takes the server away also when it is off, so the words under the pointer say that it is.
  const why = (text = '') => [slot.look && slot.title, text].filter(Boolean).join(' · ')
  if (!cell.removable) return { does: 'none', why: why(readOnly ? readOnlyWhy(readOnly) : 'Winch cannot remove it') }
  // AT3: the last agent that has it asks first.
  if (slots.filter(holds).length === 1) {
    return { does: 'ask', agents: [slot.agent.id], why: why(slots.some((s) => s.state === 'unknown') ? 'no other agent is known to have it' : offHas ? 'no other agent that is on has it' : 'no other agent has it') }
  }
  return { does: 'remove', why: why(differs ? 'its settings differ between agents, only Undo brings these back' : '') || undefined }
}

// The core says `scanning` until a scan has finished, also after one failed, so the caller says which it is.
export function buildMcpRows(data: ShownMcp, registry: RegistryAgent[], scanFailed = false): McpRow[] {
  const agents = data.agents.map((id) => registry.find((a) => a.id === id) ?? { id, name: NAMES[id], supports: NO_SUPPORT })
  return data.servers.map((server): McpRow => {
    const readOnly = server.source === 'plugin' || server.source === 'shared' ? server.source : null
    const definitions = (['claude', 'codex'] as const).flatMap((id) => server.cells[id].definition ?? []) // also of an agent not on this Mac
    const { differs } = server
    const bare = agents.map((agent): Omit<McpSlot, 'toggle'> => {
      const reported = server.cells[agent.id as McpAgent]
      const cell: McpCell = scanFailed && reported.use === 'scanning' ? { ...reported, use: 'unmeasurable', reason: 'The logs could not be scanned' } : reported
      const copy = cell.copy?.ok ? cell.copy : null
      return {
        agent,
        cell,
        ...slotState(cell),
        hint: copy && copy.carries > 0 ? `carries ${hiddenCount(copy.carries)}, not shown` : undefined,
        copyDrops: copy?.drops.length ? copy.drops.map(coreText).join(', ') : null,
      }
    })
    return {
      key: server.id,
      server,
      name: server.name,
      readOnly,
      slots: bare.map((slot) => ({ ...slot, toggle: toggleOf(slot, bare, readOnly, differs, Boolean(server.offHas)) })),
      definition: definitions[0] ?? null,
      differs,
      scriptMissing: [...new Set(definitions.flatMap((d) => d.scriptMissing))],
      offIn: server.cells.claude.offIn ?? [],
    }
  })
}

const asItemCell = (cell: McpCell): ItemCell =>
  cell.use === 'counted'
    ? { state: 'counted', sessions: 0, days: [], last: cell.last ?? null, note: cell.note }
    : cell.use === 'scanning'
      ? { state: 'scanning' }
      : { state: 'unmeasurable', reason: cell.reason ?? '', partial: cell.partial }

// The newest day over the agents. With no day, one agent that cannot be measured means Winch cannot say "Never ran".
export function lastUsedOf(cells: McpCell[]): (now: Date) => LastUsed {
  const items = cells.map(asItemCell)
  return (now) => {
    const last = lastSeen(items, now)
    const unmeasured = items.some((c) => c.state === 'unmeasurable')
    return unmeasured && (last.state === 'neverRan' || last.state === 'addedRecently') ? { state: 'unmeasurable', day: null, label: 'Unmeasurable' } : last
  }
}
// An agent whose file could not be read may have the server too, so its use is not known.
export const usedCells = (row: McpRow): McpCell[] =>
  row.slots.flatMap((s) => (holds(s) ? s.cell : s.state === 'unknown' ? { ...s.cell, use: 'unmeasurable' as const, reason: `${s.agent.name}'s file could not be read` } : []))
export const rowLastUsed = (row: McpRow, now: Date) => lastUsedOf(usedCells(row))(now)
// Why "Unmeasurable" or "Added recently", for the pointer.
export function lastUsedWhy(cells: McpCell[], last: LastUsed): string | undefined {
  if (last.state === 'unmeasurable') return cells.find((c) => c.use === 'unmeasurable')?.reason
  if (last.state === 'addedRecently') return cells.find((c) => c.note)?.note
  return undefined
}

// The second line of a row, in the mock's order. `short` writes the home folder as `~`.
export function rowLine(row: McpRow, known: string[], short: (path: string) => string): LinePart[] {
  const { server, definition } = row
  const parts: LinePart[] = []
  if (server.source === 'plugin') parts.push({ text: `${server.plugin} plugin` })
  if (server.project) parts.push({ text: projectName(server.project, known, short) }, { text: server.source === 'shared' ? 'shared' : 'only you' })
  if (row.scriptMissing.length > 0) parts.push({ text: 'script missing', warn: true })
  if (server.cells.claude.state === 'waiting') parts.push({ text: 'waiting for approval', warn: true })
  if (server.cells.claude.state === 'rejected') parts.push({ text: 'turned down' })
  if (server.cells.claude.state === 'skipped') parts.push({ text: 'not loaded', warn: true })
  if (!definition) return [...parts, { text: 'Not known: its file could not be read' }]
  const remote = isRemote(definition)
  parts.push({ text: remote ? 'Remote' : definition.transport === 'stdio' ? 'Local' : 'Unknown type' })
  if (definition.transport === 'sse') parts.push({ text: 'SSE' })
  if (definition.transport === 'ws') parts.push({ text: 'WebSocket' })
  if (remote && (definition.host || definition.url)) parts.push({ text: definition.host || definition.url! })
  if (!remote && definition.command) parts.push({ text: short(definition.command), mono: true })
  if (!remote && definition.hiddenArgs) parts.push({ text: argsCount(definition.hiddenArgs) })
  const hidden = definition.hidden.filter((h) => !h.from).length
  if (hidden > 0) parts.push({ text: hiddenCount(hidden) })
  if (row.offIn.length > 0) parts.push({ text: `off in ${row.offIn.length === 1 ? projectName(row.offIn[0], known, short) : `${row.offIn.length} projects`}` })
  return parts
}

export type ReadState = Pick<McpRows, 'rulesRead' | 'claudeRead' | 'codexRead'>

// A file Winch could not read can hold more than the count says.
export const mayBeMore = (filter: McpFilter, read: ReadState): boolean =>
  !read.claudeRead || (filter.kind === 'runs' ? !read.rulesRead : !read.codexRead)
export const countText = (count: number, more: boolean) => (more ? (count === 0 ? '?' : `${count}+`) : count)

// Where the servers that run without asking do so: "in acme-api". A rule with no folder holds in every project.
export function runsWhere(rows: McpRow[], known: string[], short: (path: string) => string): string | undefined {
  const hits = rows.filter((r) => r.server.runsWithoutAsking.length > 0)
  if (hits.length === 0) return undefined
  const dirs = hits.flatMap((r) => r.server.runsWithoutAsking.map((rule) => rule.dir))
  const folders = [...new Set(dirs.filter((d) => d !== null))]
  // A server turned off, replaced or denied somewhere does not run there, so "every project" would be too much.
  const everywhere = hits.some((r) => {
    const { offIn, replacedIn } = r.server.cells.claude
    return r.server.runsWithoutAsking.some((rule) => rule.dir === null) && !offIn?.length && !replacedIn?.length && r.server.rules.every((rule) => rule.verdict === 'allow' || rule.dir === null)
  })
  if (dirs.includes(null)) return everywhere ? 'in every project' : 'in most projects'
  return folders.length === 1 ? `in ${projectName(folders[0], known, short)}` : `in ${folders.length} projects`
}

export type FigureKind = 'runs' | 'scriptMissing' | 'off' | 'neverRan'

// A figure over the list. Null, not 0, when an unread file or a scan that has not ended could change it.
export function figure(kind: FigureKind, count: number, rows: McpRow[], read: ReadState & Pick<McpRows, 'agents'>): { value: number | null; text?: string; hint?: string } {
  // Winch reads only Claude Code's rules, so without it nothing was checked.
  if (kind === 'runs' && !read.agents.includes('claude')) return { value: null, hint: 'Codex is not checked' }
  const more = mayBeMore({ kind }, read)
  if (kind === 'neverRan') {
    const value = measuredCount(count, rows.flatMap((r) => usedCells(r).map((c) => ({ state: c.use ?? 'unmeasurable', partial: c.partial }))), more)
    if (!more) return { value }
    if (!value) return { value, hint: 'some files unreadable' }
  }
  if (!more) return { value: count }
  if (count === 0) return { value: null, hint: 'some files unreadable' }
  // Not "1+" for a rule: the unread file can also hold the one that forbids it.
  return { value: count, text: kind === 'runs' ? undefined : `${count}+`, hint: 'some files unreadable' }
}

// The projects an allow rule runs the server's tools in; null for every project the rule reaches, [] for none.
export function runsIn(server: McpServer, rule: McpRule): string[] | null {
  if (rule.verdict !== 'allow') return []
  const free = server.runsWithoutAsking.filter((w) => w.rule === rule.rule)
  // The core names the project of a project's own server also for a rule that holds everywhere.
  if (free.some((w) => w.dir === (rule.dir ?? server.project ?? null))) return null
  // A plugin's server that loads only where the person's own one is off.
  return rule.dir === null ? free.flatMap((w) => w.dir ?? []) : []
}

// Both definitions look the same on the page, so the difference is in a part that is not shown.
export const differsUnseen = (row: McpRow): boolean =>
  row.differs && new Set(row.slots.flatMap((s) => (s.cell.definition ? JSON.stringify(s.cell.definition) : []))).size === 1

export function subtitle(rows: McpRow[], agents: McpAgent[], usage: string): string {
  const remote = rows.filter((r) => isRemote(r.definition)).length
  const local = rows.filter((r) => r.definition?.transport === 'stdio').length
  const other = rows.length - remote - local
  return [`${remote} remote, ${local} local${other > 0 ? `, ${other} not known` : ''}`, ...(agents.includes('claude') ? ['prompts checked in Claude Code only'] : []), 'env and header values hidden', usage].join(' · ')
}

export function matches(row: McpRow, filter: McpFilter, now: Date): boolean {
  switch (filter.kind) {
    case 'all':
      return true
    case 'runs':
      return row.server.runsWithoutAsking.length > 0
    case 'remote':
      return isRemote(row.definition)
    case 'local':
      return row.definition?.transport === 'stdio'
    case 'scriptMissing':
      return row.scriptMissing.length > 0
    case 'off':
      return row.offIn.length > 0 || row.slots.some((s) => s.cell.state === 'off')
    case 'neverRan':
      return rowLastUsed(row, now).state === 'neverRan'
    case 'missingIn':
      // What a plugin or a project owns cannot be added, so it is not counted (LB6).
      return !row.readOnly && row.slots.some((s) => s.state === 'missing' && s.agent.id === filter.agent)
  }
}

export function countServers(rows: McpRow[], now: Date) {
  const count = (filter: McpFilter) => rows.filter((r) => matches(r, filter, now)).length
  return {
    runs: count({ kind: 'runs' }),
    remote: count({ kind: 'remote' }),
    local: count({ kind: 'local' }),
    scriptMissing: count({ kind: 'scriptMissing' }),
    off: count({ kind: 'off' }),
    neverRan: count({ kind: 'neverRan' }),
    missingIn: Object.fromEntries((rows[0]?.slots ?? []).map(({ agent }) => [agent.id, count({ kind: 'missingIn', agent: agent.id })])),
  }
}

export function filterServers(rows: McpRow[], filter: McpFilter, query: string, now: Date): McpRow[] {
  const q = query.trim().toLowerCase()
  const text = (r: McpRow) => [r.name, r.server.plugin, r.server.project, ...r.slots.flatMap((s) => [s.cell.definition?.command, s.cell.definition?.url, s.cell.definition?.host])]
  return rows.filter((r) => matches(r, filter, now) && (!q || text(r).some((t) => t?.toLowerCase().includes(q))))
}

export function sortServers(rows: McpRow[], sort: Sort, now: Date): McpRow[] {
  const byName = (a: McpRow, b: McpRow) => a.name.localeCompare(b.name, 'en') || a.server.source.localeCompare(b.server.source, 'en') || a.key.localeCompare(b.key, 'en')
  const sign = sort.dir === 'asc' ? 1 : -1
  if (sort.by === 'name') return rows.toSorted((a, b) => sign * byName(a, b))
  const day = new Map(rows.map((r) => [r.key, rowLastUsed(r, now).day ?? '']))
  return rows.toSorted((a, b) => sign * day.get(a.key)!.localeCompare(day.get(b.key)!) || byName(a, b))
}

// By where a server is set, so that no write moves a row under the pointer. Each group keeps the order of `rows`.
export const sourceOf = ({ server }: McpRow): Source => (server.source === 'user' ? 'global' : server.source === 'plugin' ? 'plugin' : 'project')
export const groupServers = (rows: McpRow[]): { source: Source; rows: McpRow[] }[] =>
  (['global', 'project', 'plugin'] as const).map((source) => ({ source, rows: rows.filter((r) => sourceOf(r) === source) })).filter((g) => g.rows.length > 0)
export const canRemoveServer = (row: McpRow) => row.slots.some((s) => holds(s) && s.toggle.does !== 'none')
