import { describe, expect, it } from 'vitest'
import {
  buildMcpRows, countServers, countText, differsUnseen, figure, filterServers, groupServers, lastUsedOf, mayBeMore, projectName, rowLastUsed, rowLine, runsIn, runsWhere, sortServers, subtitle,
} from '../../src/renderer/src/mcp/mcp-rows'
import type { McpCell, McpDefinition, McpRows, McpRule, McpServer, RegistryAgent } from '../../src/shared/wire'

const NOW = new Date('2026-12-24T01:00:00Z')
const supports = { skill: true, agent: true, hook: true, rule: true, logs: true, limits: true }
const AGENTS: RegistryAgent[] = [
  { id: 'claude', name: 'Claude Code', supports },
  { id: 'codex', name: 'Codex', supports },
]
const short = (t: string) => t.replaceAll('/h/', '~/')
const PROJECTS = ['/h/work/acme-api', '/h/work/acme-web']

const def = (more: Partial<McpDefinition> = {}): McpDefinition => ({ transport: 'stdio', command: 'npx -y thing', hidden: [], scriptMissing: [], ...more })
const has = (more: Partial<McpCell> = {}): McpCell => ({ state: 'on', definition: def(), use: 'counted', last: '2026-12-21', removable: true, switchable: true, ...more })
const missing: McpCell = { state: 'missing', copy: { ok: true, carries: 0, drops: [], signIn: false }, removable: false, switchable: false }
const notRead: McpCell = { state: 'notRead', removable: false, switchable: false }

function server(name: string, claude: McpCell, codex: McpCell = missing, more: Partial<McpServer> = {}): McpServer {
  return { id: `${more.source ?? 'user'}:${more.project ?? ''}:${name}`, name, source: 'user', cells: { claude, codex }, rules: [], runsWithoutAsking: [], differs: false, ...more }
}
const READ: Pick<McpRows, 'agents' | 'rulesRead' | 'claudeRead' | 'codexRead'> = { agents: ['claude', 'codex'], rulesRead: true, claudeRead: true, codexRead: true }
const data = (servers: McpServer[], agents: McpRows['agents'] = ['claude', 'codex']): McpRows => ({ usage: 'ready', servers, projects: PROJECTS, problems: [], ...READ, agents })
const rowsOf = (...servers: McpServer[]) => buildMcpRows(data(servers), AGENTS)
const runs = (...dirs: (string | null)[]) => ({ runsWithoutAsking: dirs.map((dir) => ({ rule: 'mcp__x', dir })) })
const where = (...servers: McpServer[]) => runsWhere(rowsOf(...servers), PROJECTS, short)

describe('figures', () => {
  it('names the project when every hit is in one', () => {
    expect(where(server('a', has(), missing, runs(PROJECTS[0])), server('b', has()))).toBe('in acme-api')
  })
  it('says every project for a global rule', () => {
    expect(where(server('a', has(), missing, runs(null, PROJECTS[0])))).toBe('in every project')
  })
  it('counts the projects otherwise, and says nothing without a hit', () => {
    expect(where(server('a', has(), missing, runs(PROJECTS[0])), server('b', has(), missing, runs(PROJECTS[1])))).toBe('in 2 projects')
    expect(where(server('a', has()))).toBeUndefined()
  })
  it('does not say every project when the server is off in one', () => {
    expect(where(server('a', has({ offIn: [PROJECTS[0]] }), missing, runs(null)))).toBe('in most projects')
  })
  it('claims no zero and no exact number while a file is unread', () => {
    const rows = rowsOf(server('a', has()))
    const unread = { ...READ, rulesRead: false }
    expect(figure('runs', 0, rows, READ)).toEqual({ value: 0 })
    expect(figure('runs', 0, rows, unread)).toMatchObject({ value: null, hint: 'some files unreadable' })
    const one = figure('runs', 1, rows, unread) // the unread file can also forbid it, so no "1+"
    expect(one).toMatchObject({ value: 1, hint: 'some files unreadable' })
    expect(one.text).toBeUndefined()
    expect(figure('scriptMissing', 1, rows, { ...READ, codexRead: false })).toMatchObject({ value: 1, text: '1+' })
  })
  it('does not say that nothing runs without asking where no rule was checked', () => {
    expect(figure('runs', 0, [], { ...READ, agents: ['codex'] })).toEqual({ value: null, hint: 'Codex is not checked' })
  })
  it('does not know who never ran before the logs are scanned', () => {
    expect(figure('neverRan', 0, rowsOf(server('a', has({ use: 'scanning', last: undefined }))), READ).value).toBeNull()
    expect(figure('neverRan', 0, rowsOf(server('a', has({ use: 'unmeasurable' }))), READ).value).toBeNull()
    expect(figure('neverRan', 0, rowsOf(server('a', has())), READ)).toEqual({ value: 0 })
    expect(figure('neverRan', 0, rowsOf(server('a', has()), server('b', has({ use: 'unmeasurable', partial: true }))), READ).value).toBeNull()
  })
  it('does not count exactly what an unread file can change', () => {
    const rows = rowsOf(server('a', has({ last: null }), { state: 'unknown', removable: false, switchable: false }), server('b', has()))
    expect(rowLastUsed(rows[0], NOW).label).toBe('Unmeasurable')
    expect(countServers(rows, NOW).neverRan).toBe(0)
    const kinds = [{ kind: 'runs' }, { kind: 'neverRan' }] as const
    expect(kinds.map((k) => mayBeMore(k, READ))).toEqual([false, false])
    expect(kinds.map((k) => mayBeMore(k, { ...READ, rulesRead: false }))).toEqual([true, false])
    expect(kinds.map((k) => mayBeMore(k, { ...READ, codexRead: false }))).toEqual([false, true])
    expect(kinds.map((k) => mayBeMore(k, { ...READ, claudeRead: false }))).toEqual([true, true])
    expect([countText(0, true), countText(2, true), countText(2, false)]).toEqual(['?', '2+', 2])
  })
})

it('counts remote and local in the subtitle', () => {
  const rows = rowsOf(server('a', has({ definition: def({ transport: 'sse' }) })), server('b', has()))
  expect(subtitle(rows, ['claude', 'codex'], 'usage since Nov 14')).toBe('1 remote, 1 local · prompts checked in Claude Code only · env and header values hidden · usage since Nov 14')
})

describe('slots', () => {
  it('shows the definition of an agent that is not on this Mac, and says the state of a read-only logo', () => {
    const waiting = has({ state: 'waiting', removable: false })
    const shared = server('fs', waiting, notRead, { source: 'shared', project: PROJECTS[0] })
    expect(buildMcpRows(data([shared], ['codex']), AGENTS)[0].definition?.command).toBe('npx -y thing')
    expect(rowsOf(shared)[0].slots[0].toggle).toMatchObject({ does: 'none', why: expect.stringMatching(/^waiting for approval · Add and Remove are off/) })
  })
  it('draws only the agents on this Mac', () => {
    const [row] = buildMcpRows(data([server('a', has())], ['claude']), AGENTS)
    expect(row.slots.map((s) => s.agent.id)).toEqual(['claude'])
    expect(row.slots[0].toggle).toEqual({ does: 'ask', agents: ['claude'], why: 'no other agent has it' })
    expect(countServers([row], NOW).missingIn).toEqual({ claude: 0 })
  })
  it('asks for the last agent and removes at once otherwise', () => {
    const [both, one] = rowsOf(server('a', has(), has()), server('b', has()))
    expect(both.slots.map((s) => s.toggle)).toMatchObject([{ does: 'remove' }, { does: 'remove' }])
    expect(one.slots.map((s) => s.toggle.does)).toEqual(['ask', 'copy'])
  })
  it('says only Undo brings a definition that differs back', () => {
    const [row] = rowsOf(server('a', has(), has(), { differs: true }))
    expect(row.differs).toBe(true)
    expect(row.slots[0].toggle).toMatchObject({ does: 'remove', why: expect.stringContaining('only Undo') })
  })
  it('gives a turned off and a waiting server their own looks', () => {
    const [off, waiting] = rowsOf(
      server('a', has(), has({ state: 'off' })),
      server('b', has({ state: 'waiting', removable: false }), notRead, { source: 'shared', project: PROJECTS[1] }),
    )
    expect(off.slots[1]).toMatchObject({ state: 'has', look: 'off', title: 'turned off', toggle: { does: 'remove', why: 'turned off' } })
    expect(waiting.slots[0]).toMatchObject({ look: 'waiting', toggle: { does: 'none' } })
    expect(waiting.slots[1].state).toBe('notRead')
  })
  it('shows a server Claude Code does not load', () => {
    const s = server('a', has({ state: 'skipped', skipped: 'It has a URL but no type' }))
    const [row] = rowsOf(s)
    expect(row.slots[0]).toMatchObject({ look: 'off', title: 'not loaded by Claude Code' })
    expect(rowLine(row, PROJECTS, short)[0]).toEqual({ text: 'not loaded', warn: true })
  })
  it('says why a copy cannot be made, and what one carries', () => {
    const [no, yes] = rowsOf(
      server('a', has(), { ...missing, copy: { ok: false, reason: 'Codex has no SSE' } }),
      server('b', has(), { ...missing, copy: { ok: true, carries: 2, drops: ['timeout'], signIn: false } }),
    )
    expect(no.slots[1].toggle).toEqual({ does: 'none', why: 'Codex has no SSE' })
    expect(yes.slots[1]).toMatchObject({ toggle: { does: 'copy' }, hint: 'carries 2 hidden values, not shown', copyDrops: 'timeout' })
  })
})

describe('last used', () => {
  const at = (...cells: McpCell[]) => lastUsedOf(cells)(NOW).label
  const never = has({ last: null })
  const unmeasured = has({ use: 'unmeasurable', last: undefined, reason: 'x' })
  it.each([
    ['the newest day', [has({ last: '2026-12-01' }), has({ last: '2026-12-23' })], 'Yesterday'],
    ['never ran', [never, never], 'Never ran'],
    ['added recently', [has({ last: null, note: 'Added in the last 24 hours' })], 'Added recently'],
    ['no claim beside an unmeasurable agent', [never, unmeasured], 'Unmeasurable'],
    ['a day beside an unmeasurable agent', [has({ last: '2026-12-24' }), unmeasured], 'Today'],
    ['scanning', [has({ use: 'scanning' }), never], 'Scanning…'],
  ])('%s', (_, cells, label) => expect(at(...(cells as McpCell[]))).toBe(label))
  it('reads a failed scan as unmeasurable', () => {
    const [row] = buildMcpRows({ ...data([server('a', has({ use: 'scanning' }))]), usage: 'scanning' }, AGENTS, true)
    expect(rowLastUsed(row, NOW).label).toBe('Unmeasurable')
  })
})

describe('second line', () => {
  const line = (s: McpServer) => rowLine(rowsOf(s)[0], PROJECTS, short).map((p) => p.text).join(' · ')
  it('follows the mock order', () => {
    expect(line(server('a', has({ definition: def({ command: 'node /h/x.js', scriptMissing: ['/h/x.js'], hidden: [{ kind: 'env', name: 'T' }] }) })))).toBe(
      'script missing · Local · node ~/x.js · 1 hidden value',
    )
    expect(line(server('a', has({ offIn: [PROJECTS[1]], definition: def({ transport: 'sse', host: 'mcp.x.dev' }) })))).toBe('Remote · SSE · mcp.x.dev · off in acme-web')
    expect(line(server('a', has({ state: 'waiting' }), notRead, { source: 'shared', project: PROJECTS[1] }))).toBe(
      'acme-web · shared · waiting for approval · Local · npx -y thing',
    )
    expect(line(server('a', has(), missing, { source: 'plugin', plugin: 'figma' }))).toBe('figma plugin · Local · npx -y thing')
  })
  it('lists a rule that runs a plugin server only where the own one is off', () => {
    const everywhere = { rule: 'mcp__plugin_p_l', verdict: 'allow', scope: 'global', dir: null, whole: true } as McpRule
    const at = (dir: string | null) => server('l', has(), missing, { rules: [everywhere], runsWithoutAsking: [{ rule: everywhere.rule, dir }] })
    expect(runsIn(at(PROJECTS[0]), everywhere)).toEqual([PROJECTS[0]])
    expect(runsIn(at(null), everywhere)).toBeNull()
    expect(runsIn(server('l', has(), missing, { rules: [everywhere] }), everywhere)).toEqual([])
  })
  it('says when only a hidden part differs', () => {
    expect(differsUnseen(rowsOf(server('a', has(), has(), { differs: true }))[0])).toBe(true)
    expect(differsUnseen(rowsOf(server('a', has(), has()))[0])).toBe(false)
  })
  it('counts the arguments that are not shown', () => {
    expect(line(server('a', has({ definition: def({ hiddenArgs: 3 }) })))).toBe('Local · npx -y thing · 3 arguments hidden')
  })
  it('does not count a value read from a variable as hidden in the file', () => {
    expect(line(server('a', has({ definition: def({ hidden: [{ kind: 'header', name: 'A', from: 'TOKEN' }] }) })))).toBe('Local · npx -y thing')
  })
})

it('writes a project in full only when another ends the same way', () => {
  expect(projectName('/h/a/web', ['/h/a/web', '/h/b/api'], short)).toBe('web')
  expect(projectName('/h/a/web', ['/h/a/web', '/h/b/web'], short)).toBe('~/a/web')
})

describe('filters and sort', () => {
  const rows = rowsOf(
    server('b', has({ offIn: [PROJECTS[0]] })),
    server('a', has({ last: null }), has({ state: 'off', last: null }), runs(null)),
    server('a', has({ last: '2026-12-23', definition: def({ transport: 'http', url: 'https://x.dev/mcp' }) }), notRead, { source: 'local', project: PROJECTS[0] }),
  )
  it('counts each chip', () => {
    expect(countServers(rows, NOW)).toEqual({ runs: 1, remote: 1, local: 2, scriptMissing: 0, off: 2, neverRan: 1, missingIn: { claude: 0, codex: 1 } })
  })
  it('filters by chip and text', () => {
    expect(filterServers(rows, { kind: 'missingIn', agent: 'codex' }, '', NOW).map((r) => r.name)).toEqual(['b'])
    expect(filterServers(rows, { kind: 'all' }, 'X.DEV', NOW).map((r) => r.server.source)).toEqual(['local'])
  })
  it('sorts by name then source, and by last use', () => {
    expect(sortServers(rows, { by: 'name', dir: 'asc' }, NOW).map((r) => `${r.name}:${r.server.source}`)).toEqual(['a:local', 'a:user', 'b:user'])
    expect(sortServers(rows, { by: 'lastUsed', dir: 'desc' }, NOW).map((r) => r.server.source)).toEqual(['local', 'user', 'user'])
  })
})

it('groups by where a server is set, so an added logo moves no row', () => {
  const plugin = server('p', has(), missing, { source: 'plugin', plugin: 'x' })
  const rows = rowsOf(server('a', has()), plugin, server('b', has(), notRead, { source: 'local', project: PROJECTS[0] }), server('c', has(), has()))
  expect(groupServers(rows).map((g) => [g.source, g.rows.map((r) => r.name)])).toEqual([['global', ['a', 'c']], ['project', ['b']], ['plugin', ['p']]])
  expect(countServers(rows, NOW).missingIn).toEqual({ claude: 0, codex: 1 }) // a plugin's cannot be added
})
