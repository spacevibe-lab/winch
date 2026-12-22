import { describe, expect, it } from 'vitest'
import {
  agentsOnMac,
  buildItemRows,
  countFilters,
  filterRows,
  lastUsed,
  losers,
  shortPath,
  sortRows,
} from '../../src/renderer/src/equipment/item-rows'
import type { Folder, InventoryItem, ItemCell, LoadoutRows, RegistryAgent } from '../../src/shared/wire'

const NOW = new Date('2026-12-22T01:00:00Z')
const supports = { skill: true, agent: true, hook: true, rule: true, logs: true, limits: true }
const AGENTS: RegistryAgent[] = [
  { id: 'claude', name: 'Claude Code', supports },
  { id: 'codex', name: 'Codex', supports },
]
const ran = (sessions: number, last: string | null, note?: string): ItemCell => ({ state: 'counted', sessions, days: [], last, note })
const missing: ItemCell = { state: 'missing' }

const folder = (path: string, ownedBy: string, copyTarget = true, readBy = [ownedBy]): Folder => ({
  path,
  realPath: path,
  kind: 'skill',
  readBy,
  ownedBy,
  copyTarget,
})
const FOLDERS = [
  folder('/h/.claude/skills', 'claude'),
  folder('/h/.codex/skills', 'codex'),
  folder('/h/.agents/skills', 'codex', false),
  folder('/h/.claude/plugins/neon/skills', 'claude', false),
  folder('/h/work/acme/.claude/skills', 'claude', false),
]

function item(name: string, cli: string, cells: Record<string, ItemCell>, more: Partial<InventoryItem> = {}): InventoryItem {
  const dir = more.folder ?? `/h/.${cli}/skills`
  return {
    id: `${cli}:skill:local:${name}`,
    cli,
    kind: 'skill',
    name,
    description: `About ${name}`,
    owner: 'user',
    removable: true,
    scope: 'global',
    project: null,
    key: `skill:${more.project ?? ''}:${name}`,
    cliCells: cells,
    folder: dir,
    realPath: `${dir}/${name}`,
    ...more,
  }
}

const loadout = (items: InventoryItem[], extraItems: InventoryItem[] = [], folders = FOLDERS): LoadoutRows => ({
  usage: 'ready',
  items,
  extraItems,
  problems: [],
  extraProblems: [],
  folders,
  roots: { claude: '/h/.claude', codex: '/h/.codex' },
})
const rowsOf = (l: LoadoutRows) => buildItemRows(l, AGENTS, 'skill')

describe('buildItemRows', () => {
  it('makes one row of a skill two agents hold', () => {
    const cells = { claude: ran(3, '2026-12-21'), codex: ran(1, '2026-12-20') }
    const [row, ...rest] = rowsOf(loadout([item('explain', 'claude', cells), item('explain', 'codex', cells)]))
    expect(rest).toEqual([])
    expect(row.slots.map((s) => s.state)).toEqual(['has', 'has'])
    expect(row.slots.map((s) => s.folder)).toEqual(['/h/.claude/skills', '/h/.codex/skills'])
  })

  it('offers a copy where a global skill is missing', () => {
    const [row] = rowsOf(loadout([item('tdd', 'claude', { claude: ran(1, '2026-12-21'), codex: missing })]))
    expect(row.slots[1]).toMatchObject({ state: 'missing', copyTo: '/h/.codex/skills' })
    expect(row.copyId).toBe('claude:skill:local:tdd')
  })

  it('keeps a plugin skill read-only: missing elsewhere, but no copy and no remove', () => {
    const neon = item('neon', 'claude', { claude: ran(1, '2026-12-21'), codex: missing }, {
      owner: 'neon',
      removable: false,
      folder: '/h/.claude/plugins/neon/skills',
    })
    const [row] = rowsOf(loadout([neon]))
    expect(row).toMatchObject({ readOnly: 'plugin', copyId: null })
    expect(row.slots[1]).toMatchObject({ state: 'missing', copyTo: null })
    expect(row.slots[0].removable).toBe(false)
  })

  it('leaves a project skill blank for an agent whose project folder is not read (SA2)', () => {
    const bench = item('bench', 'claude', { claude: ran(0, null), codex: missing }, {
      scope: 'project',
      project: '/h/work/acme',
      removable: false,
      folder: '/h/work/acme/.claude/skills',
    })
    const [row] = rowsOf(loadout([bench]))
    expect(row).toMatchObject({ readOnly: 'project', copyId: null, project: '/h/work/acme' })
    expect(row.slots[1].state).toBe('notRead')
  })

  it('reads the shared ~/.agents/skills as a removable Codex skill', () => {
    const shared = item('shared', 'codex', { claude: missing, codex: ran(0, null) }, { removable: false, folder: '/h/.agents/skills' })
    const [row] = rowsOf(loadout([], [shared]))
    expect(row.readOnly).toBeNull()
    expect(row.slots[1]).toMatchObject({ state: 'has', removable: true })
    expect(row.slots[0].copyTo).toBe('/h/.claude/skills')
  })

  it('marks an agent that reads the skill only through another agent\'s folder', () => {
    const folders = [folder('/h/.claude/skills', 'claude', true, ['claude', 'codex']), folder('/h/.codex/skills', 'codex')]
    const [row] = rowsOf(loadout([item('x', 'claude', { claude: ran(1, '2026-12-21'), codex: ran(0, null) })], [], folders))
    expect(row.slots[1]).toMatchObject({ state: 'via', folder: '/h/.claude/skills' })
  })

  it('says unknown, not missing, for a folder that could not be read', () => {
    const [row] = rowsOf(loadout([item('x', 'claude', { claude: ran(1, '2026-12-21'), codex: { state: 'unknown' } })]))
    expect(row.slots[1]).toMatchObject({ state: 'unknown', copyTo: null })
  })
})

describe('agentsOnMac', () => {
  it('leaves out an agent with no folder on this Mac', () => {
    expect(agentsOnMac(loadout([], [], [FOLDERS[0]]), AGENTS, 'skill').map((a) => a.id)).toEqual(['claude'])
  })
})

describe('lastUsed', () => {
  const of = (claude: ItemCell, codex: ItemCell = missing) => {
    const holders = codex === missing ? ['claude'] : ['claude', 'codex']
    return lastUsed(rowsOf(loadout(holders.map((cli) => item('x', cli, { claude, codex }))))[0], NOW)
  }
  it('names the newest day over every agent, in the UTC days the logs use', () => {
    expect(of(ran(1, '2026-12-22'))).toEqual({ state: 'ran', day: '2026-12-22', label: 'Today' })
    expect(of(ran(1, '2026-12-10'), ran(1, '2026-12-21')).label).toBe('Yesterday')
    expect(of(ran(1, '2026-12-10')).label).toBe('12 days ago')
  })
  it('tells never ran, added recently, unmeasurable and scanning apart', () => {
    expect(of(ran(0, null)).label).toBe('Never ran')
    expect(of(ran(0, null, 'Added in the last 24 hours')).label).toBe('Added recently')
    expect(of({ state: 'unmeasurable', reason: 'No logs' }).label).toBe('Unmeasurable')
    expect(of({ state: 'scanning' }).label).toBe('Scanning…')
  })
  it('judges never ran over measured agents only (RD-R10)', () => {
    expect(of(ran(0, null), { state: 'unmeasurable', reason: 'No logs' }).label).toBe('Never ran')
  })
})

describe('filters', () => {
  const l = loadout([
    item('both', 'claude', { claude: ran(2, '2026-12-20'), codex: ran(0, null) }),
    item('both', 'codex', { claude: ran(2, '2026-12-20'), codex: ran(0, null) }),
    item('alone', 'claude', { claude: ran(0, null), codex: missing }),
    item('fresh', 'codex', { claude: missing, codex: ran(0, null, 'Added in the last 24 hours') }),
  ])
  const rows = rowsOf(l)
  it('counts each chip', () => {
    expect(countFilters(rows, NOW)).toEqual({
      all: 3, inEvery: 1, notInEvery: 2, neverRan: 1, ran: 1, addedRecently: 1, missingIn: { claude: 1, codex: 1 },
    })
  })
  it('filters by chip and by text together', () => {
    const names = (f: Parameters<typeof filterRows>[1], q = '') => filterRows(rows, f, q, NOW).map((r) => r.name)
    expect(names({ kind: 'missingIn', agent: 'codex' })).toEqual(['alone'])
    expect(names({ kind: 'all' }, 'ABOUT fr')).toEqual(['fresh'])
    expect(names({ kind: 'neverRan' }, 'both')).toEqual([])
  })
  it('sorts by name and by last used, never ran last', () => {
    expect(sortRows(rows, { by: 'name', dir: 'asc' }, NOW).map((r) => r.name)).toEqual(['alone', 'both', 'fresh'])
    expect(sortRows(rows, { by: 'lastUsed', dir: 'desc' }, NOW)[0].name).toBe('both')
  })
})

describe('losers', () => {
  it('names the agents that no longer have the skill', () => {
    const cells = { claude: ran(3, '2026-12-21'), codex: ran(1, '2026-12-20') }
    const [row] = rowsOf(loadout([item('explain', 'claude', cells), item('explain', 'codex', cells)]))
    expect(losers(row, ['claude'])).toEqual(['claude'])
    expect(losers(row, ['claude', 'codex'])).toEqual(['claude', 'codex'])
  })
})

describe('shortPath', () => {
  it('shortens only the home folder', () => {
    const roots = { claude: '/h/.claude', codex: '/h/.codex' }
    expect(shortPath('/h/.claude/skills', roots)).toBe('~/.claude/skills')
    expect(shortPath('/hx/.claude', roots)).toBe('/hx/.claude')
    expect(shortPath('/h/x', { claude: '/etc/claude' })).toBe('/h/x')
  })
})
