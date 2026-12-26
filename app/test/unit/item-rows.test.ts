import { describe, expect, it } from 'vitest'
import {
  agentsOnMac,
  allCopies,
  buildItemRows,
  countFilters,
  filterRows,
  groupRows,
  holdGroups,
  holds,
  logoPlaces,
  measuredCount,
  measuredSessions,
  sessionsShown,
  lastUsed,
  planRemoval,
  shortAge,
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
    entry: name,
    path: `${dir}/${name}`,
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
  hooks: [],
  events: {},
  folders,
  roots: { claude: '/h/.claude', codex: '/h/.codex' },
})
const rowsOf = (l: LoadoutRows) => buildItemRows(l, AGENTS, 'skill')

// Codex is turned off (MC3): it is in no row, but a write still has to know what it reads.
describe('an agent that is turned off', () => {
  const [CLAUDE, CODEX] = AGENTS
  const off = (l: LoadoutRows) => ({ ...l, off: [CODEX] })
  const cells = { claude: ran(3, '2026-12-21'), codex: ran(1, '2026-12-20') }
  const both = [item('explain', 'claude', cells), item('explain', 'codex', cells), item('its', 'codex', { claude: missing, codex: ran(1, '2026-12-20') })]

  it('has no slot, and a skill only it has is no row', () => {
    const rows = buildItemRows(off(loadout(both)), [CLAUDE], 'skill')
    expect(rows.map((r) => [r.name, r.slots.map((s) => s.agent.id), r.members.map((m) => m.readers)])).toEqual([['explain', ['claude'], [['claude']]]])
  })

  it('is named to the core as keeping its own copy', () => {
    const l = off(loadout(both))
    expect(buildItemRows(l, [CLAUDE], 'skill')[0].slots[0].toggle).toMatchObject({ does: 'ask', why: 'no other agent that is on has it' })
    expect(planRemoval(buildItemRows(l, [CLAUDE], 'skill')[0], allCopies(l), ['claude'])).toMatchObject({ blocked: null, paths: ['/h/.claude/skills/explain'], stillHave: ['codex'] })
  })

  it('stops a removal that would take its file too', () => {
    const folders = [folder('/h/.claude/skills', 'claude'), { ...folder('/h/.codex/skills', 'codex'), realPath: '/h/.claude/skills', readBy: ['claude', 'codex'] }]
    const l = off(loadout([item('explain', 'claude', cells)], [], folders))
    const [row] = buildItemRows(l, [CLAUDE], 'skill')
    expect(row.slots[0].toggle).toEqual({ does: 'none', why: 'Cannot be removed: Codex, which is turned off in Winch, reads it too' })
  })

  it('is named where a copy would reach it', () => {
    const l = { ...loadout([item('tdd', 'codex', { claude: missing, codex: ran(1, '2026-12-21') })], [], [{ ...FOLDERS[0], readBy: ['claude', 'other'] }, FOLDERS[1]]), off: [{ ...CODEX, id: 'other', name: 'Other' }] }
    expect(buildItemRows(l, AGENTS, 'skill')[0].slots[0]).toMatchObject({ state: 'missing', alsoReads: ['Other'] })
  })
})

describe('buildItemRows', () => {
  it('makes one row of a skill two agents hold', () => {
    const cells = { claude: ran(3, '2026-12-21'), codex: ran(1, '2026-12-20') }
    const [row, ...rest] = rowsOf(loadout([item('explain', 'claude', cells), item('explain', 'codex', cells)]))
    expect(rest).toEqual([])
    expect(row.slots.map((s) => s.state)).toEqual(['has', 'has'])
    expect(row.slots.map((s) => s.folders)).toEqual([['/h/.claude/skills'], ['/h/.codex/skills']])
  })

  it('offers a copy where a global skill is missing', () => {
    const [row] = rowsOf(loadout([item('tdd', 'claude', { claude: ran(1, '2026-12-21'), codex: missing })]))
    expect(row.slots[1]).toMatchObject({ state: 'missing', copyTo: '/h/.codex/skills' })
    expect(row.writeId).toBe('claude:skill:local:tdd')
  })

  it('keeps a plugin skill read-only: missing elsewhere, but no copy and no remove', () => {
    const neon = item('neon', 'claude', { claude: ran(1, '2026-12-21'), codex: missing }, {
      owner: 'neon',
      removable: false,
      folder: '/h/.claude/plugins/neon/skills',
    })
    const [row] = rowsOf(loadout([neon]))
    expect(row).toMatchObject({ readOnly: 'plugin', writeId: null })
    expect(row.slots[1]).toMatchObject({ state: 'missing', copyTo: null })
  })

  it('leaves a project skill blank for an agent whose project folder is not read (SA2)', () => {
    const bench = item('bench', 'claude', { claude: ran(0, null), codex: missing }, {
      scope: 'project',
      project: '/h/work/acme',
      removable: false,
      folder: '/h/work/acme/.claude/skills',
    })
    const [row] = rowsOf(loadout([bench]))
    expect(row).toMatchObject({ readOnly: 'project', writeId: null, project: '/h/work/acme' })
    expect(row.slots[1].state).toBe('notRead')
  })

  it('reads the shared ~/.agents/skills as a removable Codex skill', () => {
    const shared = item('shared', 'codex', { claude: missing, codex: ran(0, null) }, { removable: false, folder: '/h/.agents/skills' })
    const [row] = rowsOf(loadout([], [shared]))
    expect(row.readOnly).toBeNull()
    expect(row.slots[1]).toMatchObject({ state: 'has', folders: ['/h/.agents/skills'] })
    expect(row.slots[0].copyTo).toBe('/h/.claude/skills')
  })

  it('marks an agent that reads the skill only through another agent\'s folder', () => {
    const folders = [folder('/h/.claude/skills', 'claude', true, ['claude', 'codex']), folder('/h/.codex/skills', 'codex')]
    const [row] = rowsOf(loadout([item('x', 'claude', { claude: ran(1, '2026-12-21'), codex: ran(0, null) })], [], folders))
    expect(row.slots[1]).toMatchObject({ state: 'via', folders: ['/h/.claude/skills'] })
  })

  it('says unknown, not missing, for a folder that could not be read', () => {
    const [row] = rowsOf(loadout([item('x', 'claude', { claude: ran(1, '2026-12-21'), codex: { state: 'unknown' } })]))
    expect(row.slots[1]).toMatchObject({ state: 'unknown', copyTo: null })
  })
})

describe('planRemoval', () => {
  const cells = { claude: ran(1, '2026-12-21'), codex: ran(1, '2026-12-21') }
  const l = loadout([item('x', 'claude', cells), item('x', 'codex', cells)])
  const plan = (unreadable: LoadoutRows['unreadable'], agents: string[]) => {
    const rows = { ...l, unreadable }
    return planRemoval(rowsOf(rows)[0], allCopies(rows), agents)
  }
  it('is not sure an agent loses a skill when some of its skills could not be read', () => {
    expect(plan({ codex: ['skill'] }, ['claude', 'codex'])).toMatchObject({ lost: ['claude', 'codex'], unsure: ['codex'] })
  })
  it('is sure when what could not be read is of another kind, or of an agent that keeps it', () => {
    expect(plan(undefined, ['codex']).unsure).toEqual([])
    expect(plan({ codex: ['agent', 'hook'] }, ['codex']).unsure).toEqual([])
    expect(plan({ codex: ['skill'] }, ['claude']).unsure).toEqual([])
  })
})

describe('agentsOnMac', () => {
  it('keeps an agent whose folders could not be read', () => {
    const l = loadout([item('x', 'claude', { claude: ran(1, '2026-12-21'), codex: { state: 'unknown' } })], [], [FOLDERS[0]])
    expect(agentsOnMac(l, AGENTS, 'skill').map((a) => a.id)).toEqual(['claude', 'codex'])
  })
  it('keeps it too when only the shared folder has skills', () => {
    const shared = item('x', 'codex', { claude: { state: 'unknown' }, codex: ran(0, null) }, { folder: '/h/.agents/skills' })
    expect(agentsOnMac(loadout([], [shared], [FOLDERS[1], FOLDERS[2]]), AGENTS, 'skill').map((a) => a.id)).toEqual(['claude', 'codex'])
  })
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
    expect(['2026-12-22', '2026-12-21', '2026-11-23', '2026-11-22', '2025-12-23', '2025-12-22'].map((d) => shortAge(d, NOW))).toEqual(['Today', '1d', '29d', '1mo', '12mo', '1y'])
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
  it('does not say never ran while some logs of an agent that has it could not be read', () => {
    const unread: ItemCell = { state: 'unmeasurable', reason: 'Some session logs could not be read', partial: true }
    expect(of(ran(0, null), unread)).toEqual({ state: 'unmeasurable', day: null, label: 'Unmeasurable', why: 'Some session logs could not be read' })
    expect(of(ran(1, '2026-12-22'), unread).label).toBe('Today')
    expect([measuredCount(0, [ran(0, null), unread]), measuredCount(1, [ran(0, null), unread])]).toEqual([null, 1])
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
  it('counts each chip and each agent', () => {
    expect(countFilters(rows, NOW)).toMatchObject({
      neverRan: 1, addedRecently: 1, from: { global: 3, project: 0, plugin: 0 },
      agents: [{ missing: 1, copyable: 1, unknown: 0 }, { missing: 1, copyable: 1, unknown: 0 }],
    })
  })
  it('puts what an agent lacks first, and names the agent when it is one', () => {
    const shape = (rs: typeof rows) => groupRows(rs).map((g) => [g.title, g.rows.map((r) => r.name)])
    expect(shape(rows)).toEqual([['Missing in an agent', ['alone', 'fresh']], ['In every agent', ['both']]])
    expect(shape(rows.filter((r) => r.name !== 'fresh'))).toEqual([['Missing in Codex', ['alone']], ['In every agent', ['both']]])
  })
  it('keeps every row in its place while the pointer holds the list', () => {
    const shown = groupRows(sortRows(rows, { by: 'name', dir: 'asc' }, NOW))
    const later = rows.filter((r) => r.name !== 'alone').map((r) => ({ ...r, slots: rows.find((x) => x.name === 'both')!.slots }))
    const added = { ...rows.find((r) => r.name === 'alone')!, key: 'new', name: 'new' }
    const held = holdGroups(shown, groupRows([...later, added]), [...later, added])
    expect(held.map((g) => [g.id, g.title, g.rows.map((r) => r.name)])).toEqual([['missing', 'Missing in Codex', ['fresh']], ['every', 'In every agent', ['both']]])
    expect(held[0].rows[0].slots.every(holds)).toBe(true) // the row itself is the new one
  })
  it('adds up the sessions of the agents that have the item, and knows none when none was measured', () => {
    const slot = (state: 'has' | 'missing', cell: object) => ({ state, cell }) as never
    expect(measuredSessions({ slots: [slot('has', ran(4, null)), slot('has', ran(3, null)), slot('missing', missing)] })).toBe(7)
    expect(measuredSessions({ slots: [slot('has', ran(4, null)), slot('has', { state: 'unmeasurable', reason: '' })] })).toBe(4)
    expect(measuredSessions({ slots: [slot('has', { state: 'unmeasurable', reason: '' })] })).toBeNull()
  })
  it('says a total that leaves an agent out as a lower bound, and a 0 like that as not known', () => {
    const slot = (name: string, state: string, cell: object) => ({ agent: { id: name, name, supports }, state, cell }) as never
    const shown = (...slots: never[]) => { const { text, hint } = sessionsShown({ slots }); return [text, hint] }
    const lost = { state: 'unmeasurable', reason: 'No logs' }
    expect(shown(slot('A', 'has', ran(1200, null)), slot('B', 'has', ran(3, null)))).toEqual(['1.2K', '1,203 sessions: A 1,200, B 3'])
    expect(shown(slot('A', 'has', ran(1, null)), slot('B', 'missing', missing))).toEqual(['1', '1 session'])
    expect(shown(slot('A', 'has', ran(87, null)), slot('B', 'has', lost))).toEqual(['87+', 'At least 87 sessions: A 87, B unmeasurable (No logs)'])
    expect(shown(slot('A', 'has', ran(87, null)), slot('B', 'unknown', { state: 'unknown' }))).toEqual(['87+', 'At least 87 sessions: A 87, B not known'])
    expect(shown(slot('A', 'has', ran(0, null)), slot('B', 'has', lost))).toEqual(['n/a', 'Unmeasurable: A 0, B unmeasurable (No logs)'])
    expect(shown(slot('A', 'has', ran(0, null)))).toEqual(['0', '0 sessions'])
    const named = (name: string, ...slots: never[]) => ({ key: name, name, slots }) as never
    const order = sortRows([named('unsure', slot('A', 'has', ran(0, null)), slot('B', 'has', lost)), named('zero', slot('A', 'has', ran(0, null))), named('none', slot('A', 'has', lost))], { by: 'sessions', dir: 'desc' }, NOW)
    expect(order.map((r) => r.name)).toEqual(['zero', 'none', 'unsure']) // what reads "n/a" stands together, last
    expect(shown(slot('A', 'has', { state: 'scanning' }), slot('B', 'has', ran(3, null)))).toEqual(['…', 'Scanning the session logs'])
  })
  it('does not know a figure nothing was measured for', () => {
    const [counted, scanning, unmeasurable] = [{ state: 'counted' }, { state: 'scanning' }, { state: 'unmeasurable' }]
    expect([measuredCount(0, [counted, unmeasurable]), measuredCount(3, [counted], true)]).toEqual([0, 3])
    expect([measuredCount(0, [counted, scanning]), measuredCount(0, [unmeasurable]), measuredCount(0, []), measuredCount(0, [counted], true)]).toEqual([null, null, null, null])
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
  it('sorts by the sessions of all agents together, and what has no number last', () => {
    const cells = (claude: ItemCell, codex: ItemCell) => ({ claude, codex })
    const two = (name: string, claude: ItemCell, codex: ItemCell) => [item(name, 'claude', cells(claude, codex)), item(name, 'codex', cells(claude, codex))]
    const all = rowsOf(loadout([...two('split', ran(5, null), ran(6, null)), ...two('one', ran(10, null), ran(0, null)), ...two('none', ran(0, null), ran(0, null)), ...two('a', { state: 'scanning' }, { state: 'scanning' })]))
    expect(sortRows(all, { by: 'sessions', dir: 'desc' }, NOW).map((r) => r.name)).toEqual(['split', 'one', 'none', 'a'])
  })
})

describe('two copies under one name', () => {
  const cells = { claude: ran(1, '2026-12-21'), codex: missing }
  const draft = item('foo', 'claude', cells, { id: 'draft', entry: 'a-foo-old', path: '/h/.claude/skills/a-foo-old', realPath: '/h/.claude/skills/a-foo-old', description: 'Old' })
  it('copies the one whose folder has the name, and shows both paths', () => {
    const [row] = rowsOf(loadout([draft, item('foo', 'claude', cells)]))
    expect(row).toMatchObject({ writeId: 'claude:skill:local:foo', description: 'About foo', copyFrom: '/h/.claude/skills/foo' })
    expect(row.slots[0].folders).toEqual(['/h/.claude/skills/a-foo-old', '/h/.claude/skills/foo'])
  })
})

describe('copies the core would refuse', () => {
  const cells = { claude: ran(1, '2026-12-21'), codex: missing }
  it('says so for a folder name Winch cannot write', () => {
    const [row] = rowsOf(loadout([item('pdf', 'claude', cells, { entry: 'PDF_Tools' })]))
    expect(row.slots[1].copyTo).toBeNull()
    expect(row.slots[1].copyBlocked).toContain('lowercase')
  })
  it('says so when the folder is taken by another skill', () => {
    const other = item('other', 'codex', { claude: missing, codex: ran(1, '2026-12-21') }, { entry: 'foo' })
    const row = rowsOf(loadout([item('foo', 'claude', cells), other])).find((r) => r.name === 'foo')!
    expect(row.slots[1]).toMatchObject({ copyTo: null, copyBlocked: 'cannot be added: a folder named foo already holds other' })
  })
})

describe('project skills', () => {
  it('stay out of the headline count', () => {
    const both = { claude: ran(1, '2026-12-21'), codex: ran(1, '2026-12-21') }
    const bench = item('bench', 'claude', { claude: ran(0, null), codex: missing }, { scope: 'project', project: '/h/work/acme', removable: false, folder: '/h/work/acme/.claude/skills' })
    const counts = countFilters(rowsOf(loadout([item('x', 'claude', both), item('x', 'codex', both), bench])), NOW)
    expect(counts).toMatchObject({ from: { global: 1, project: 1 }, agents: [{ missing: 0 }, { missing: 0 }] })
  })
})

describe('subagents', () => {
  const file = (name: string, cli: 'claude' | 'codex', entry = `${name}.${cli === 'claude' ? 'md' : 'toml'}`, more: Partial<InventoryItem> = {}) => {
    const dir = `/h/.${cli}/agents`
    const cells = cli === 'claude' ? { claude: ran(1, '2026-12-21'), codex: missing } : { claude: missing, codex: ran(1, '2026-12-21') }
    return item(name, cli, cells, {
      id: `${cli}:agent:local:${entry}`, kind: 'agent', entry, folder: dir, path: `${dir}/${entry}`, realPath: `${dir}/${entry}`, key: `agent::${name}`, ...more,
    })
  }
  const folders = ['claude', 'codex'].map((id) => ({ ...folder(`/h/.${id}/agents`, id), kind: 'agent' as const }))
  const agentRows = (items: InventoryItem[]) => buildItemRows(loadout(items, [], folders), AGENTS, 'agent')

  it('says which fields a copy drops, in each direction (SA1)', () => {
    const [toCodex, toClaude] = [agentRows([file('rev', 'claude')])[0].slots[1], agentRows([file('rev', 'codex')])[0].slots[0]]
    expect(toCodex).toMatchObject({ copyTo: '/h/.codex/agents', copyDrops: 'tools and model' })
    expect(toClaude).toMatchObject({ copyTo: '/h/.claude/agents', copyDrops: 'model and sandbox mode' })
  })
  it('says nothing is dropped for a skill, which is copied whole', () => {
    expect(rowsOf(loadout([item('tdd', 'claude', { claude: ran(1, null), codex: missing })]))[0].slots[1].copyDrops).toBeNull()
  })
  it.each(['', '   '])('offers no copy with the description "%s", because Codex would ignore the file', (description) => {
    const [row] = agentRows([file('rev', 'claude', 'rev.md', { description })])
    expect(row.slots[1]).toMatchObject({ copyTo: null, copyBlocked: 'cannot be added: it has no description' })
  })
  it('offers no copy when the file it would write holds another subagent', () => {
    const row = agentRows([file('rev', 'claude'), file('other', 'codex', 'rev.toml')]).find((r) => r.name === 'rev')!
    expect(row.slots[1]).toMatchObject({ copyTo: null, copyBlocked: 'cannot be added: a file named rev.toml already holds other' })
  })
  it('offers no copy when a file its agent ignores is in the way', () => {
    const inTheWay = folders.map((f) => (f.ownedBy === 'codex' ? { ...f, ignored: ['Rev.toml'] } : f))
    const [row] = buildItemRows(loadout([file('rev', 'claude')], [], inTheWay), AGENTS, 'agent')
    expect(row.slots[1]).toMatchObject({ copyTo: null, copyBlocked: 'cannot be added: Codex ignores the file rev.toml that is already there' })
  })
  it('offers the copy when only the file of the other format has that name', () => {
    const row = agentRows([file('rev', 'claude'), file('other', 'codex', 'rev.md')]).find((r) => r.name === 'rev')!
    expect(row.slots[1].copyTo).toBe('/h/.codex/agents')
  })
  it('copies the file named like the subagent when two files share its name', () => {
    const [row] = agentRows([file('rev', 'claude', 'a-old.md', { description: 'Old' }), file('rev', 'claude')])
    expect(row).toMatchObject({ writeId: 'claude:agent:local:rev.md', copyFrom: '/h/.claude/agents/rev.md' })
  })

  const removal = (items: InventoryItem[], agent = 0) => agentRows(items).find((r) => r.name === 'rev')!.slots[agent].toggle
  it('says that only Undo brings a version back, because a copy is made from the other agent\'s', () => {
    const why = (name: string) => `only Undo brings this version back, adding it again uses ${name}'s`
    expect(removal([file('rev', 'claude'), file('rev', 'codex')])).toEqual({ does: 'remove', why: why('Codex') })
    expect(removal([file('rev', 'claude'), file('rev', 'codex')], 1)).toEqual({ does: 'remove', why: why('Claude Code') })
  })
  it('asks when one click removes two files that share the name', () => {
    const items = [file('rev', 'claude'), file('rev', 'claude', 'a-old.md'), file('rev', 'codex')]
    expect(removal(items)).toEqual({ does: 'ask', agents: ['claude'], why: '2 copies go' })
    expect(removal(items, 1)).toMatchObject({ does: 'remove' })
  })
})

describe('shortPath', () => {
  it('shortens only the home folder', () => {
    expect(shortPath('/h/.claude/skills', '/h')).toBe('~/.claude/skills')
    expect(shortPath('/h/work/.claude/skills', '/h')).toBe('~/work/.claude/skills')
    expect(shortPath('/hx/.claude', '/h')).toBe('/hx/.claude')
    expect(shortPath('/h/x', null)).toBe('/h/x')
  })
})

describe('what a click on a logo does', () => {
  const cells = { claude: ran(1, '2026-12-20'), codex: ran(1, '2026-12-20') }
  const claude = (more: Partial<InventoryItem> = {}) => item('foo', 'claude', cells, more)
  const codex = (more: Partial<InventoryItem> = {}) => item('foo', 'codex', cells, more)
  const toggles = (items: InventoryItem[]) => Object.fromEntries(rowsOf(loadout(items))[0].slots.map((s) => [s.agent.id, s.toggle]))

  it('removes at once while another agent keeps its own copy', () => {
    expect(toggles([claude(), codex()])).toEqual({ claude: { does: 'remove' }, codex: { does: 'remove' } })
  })

  it('copies to an agent without it, and asks before the last one loses it', () => {
    expect(toggles([item('foo', 'claude', { claude: ran(1, null), codex: missing })])).toEqual({
      claude: { does: 'ask', agents: ['claude'], why: 'no other agent has it' },
      codex: { does: 'copy' },
    })
  })

  it('asks when the file goes from the other agent too, not when only a link goes', () => {
    const linked = codex({ owner: 'link', realPath: '/h/.claude/skills/foo', trail: ['/h/.codex/skills/foo', '/h/.claude/skills/foo/SKILL.md'] })
    expect(toggles([claude(), linked])).toEqual({
      claude: { does: 'ask', agents: ['claude', 'codex'], why: 'Codex loses it too' },
      codex: { does: 'remove' },
    })
  })

  it('asks when the other agent reads it through this agent\'s link', () => {
    const real = '/h/dotfiles/foo'
    const first = claude({ owner: 'link', realPath: real, trail: ['/h/.claude/skills/foo', `${real}/SKILL.md`] })
    const through = codex({ owner: 'link', realPath: real, trail: ['/h/.codex/skills/foo', '/h/.claude/skills/foo', `${real}/SKILL.md`] })
    expect(toggles([first, through])).toEqual({
      claude: { does: 'ask', agents: ['claude', 'codex'], why: 'Codex loses it too' },
      codex: { does: 'remove' },
    })
  })

  it('asks when another skill of the same agent stands on it', () => {
    const qa = item('qa', 'claude', cells, { owner: 'link', trail: ['/h/.claude/skills/qa', '/h/.claude/skills/foo/qa/SKILL.md'] })
    expect(toggles([claude(), qa, codex()]).claude).toEqual({ does: 'ask', agents: ['claude'], why: 'qa goes too' })
  })

  it('does not ask when one folder is read under two paths', () => {
    const real = '/h/.agents/skills/foo'
    const own = codex({ trail: [real, `${real}/SKILL.md`], realPath: real })
    const shared = codex({ id: 'codex:skill:agents:foo', folder: '/h/.agents/skills', path: real, realPath: real, removable: false })
    const folders = [FOLDERS[0], { ...FOLDERS[1], realPath: '/h/.agents/skills' }, FOLDERS[2]]
    const at = (l: LoadoutRows) => rowsOf(l)[0].slots[1].toggle
    expect(at(loadout([claude(), own], [shared], folders))).toEqual({ does: 'remove' })
    expect(at(loadout([claude(), codex()], [shared]))).toEqual({ does: 'ask', agents: ['codex'], why: '2 copies go' })
  })

  it('says what kind goes along when it is not a skill', () => {
    const rev = item('rev', 'claude', cells, {
      id: 'claude:agent:local:rev.md', kind: 'agent', key: 'agent::rev', owner: 'link', folder: '/h/.claude/agents',
      trail: ['/h/.claude/agents/rev.md', '/h/.claude/skills/foo/rev.md'],
    })
    const l = loadout([claude(), rev, codex()], [], [...FOLDERS, { ...folder('/h/.claude/agents', 'claude'), kind: 'agent' }])
    expect(rowsOf(l)[0].slots[0].toggle).toEqual({ does: 'ask', agents: ['claude'], why: 'the subagent rev goes too' })
  })

  it('is no control on a plugin or project skill', () => {
    const plugin = claude({ owner: 'neon', removable: false, folder: '/h/.claude/plugins/neon/skills' })
    expect(toggles([plugin]).claude).toEqual({ does: 'none', why: 'Read-only: it belongs to a plugin' })
    const project = claude({ removable: false, scope: 'project', project: '/h/work/acme', folder: '/h/work/acme/.claude/skills' })
    expect(toggles([project]).claude).toEqual({ does: 'none', why: 'Read-only: it belongs to a project' })
  })
})

describe('logoPlaces', () => {
  it('lets the logos stand apart, up to six of them with more room', () => {
    expect([1, 2, 5, 6, 7, 10].map((n) => logoPlaces(n).width)).toEqual([56, 56, 144, 174, 186, 267])
    expect([2, 5, 6, 7, 10].map((n) => logoPlaces(n).step)).toEqual([30, 30, 30, 27, 27])
  })
  it('never needs more than its width, up to the ten agents of the target', () => {
    for (let n = 1; n <= 10; n++) {
      const { width, step, tucked } = logoPlaces(n)
      expect(24 + (n - 1) * Math.max(step, tucked), `${n} agents`).toBeLessThanOrEqual(width)
    }
  })
})
