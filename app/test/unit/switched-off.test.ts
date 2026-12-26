// What the pages get of the core's answers once an agent is turned off (MC3).
import { describe, expect, it } from 'vitest'
import { activityWithout, mcpWithout, rowsWithout, storageWithout, usageWithout } from '../../src/renderer/src/switched-off'
import type { ActivityReport, CleanScan, LoadoutRows, McpCell, McpRows, McpServer, RegistryAgent } from '../../src/shared/wire'

const supports = { skill: true, agent: true, hook: true, rule: true, logs: true, limits: true }
const CODEX: RegistryAgent = { id: 'codex', name: 'Codex', supports }
const ROOTS = { claude: '/h/.claude', codex: '/h/.codex' }
const PROBLEMS = ['/h/.codex cannot be read, so nothing of it can be shown', '/h/.claude.json could not be read', '/h/.claude/settings.json is not valid JSON', '/h/.agents/skills could not be read']

const rows: LoadoutRows = {
  usage: 'ready', items: [], hooks: [], extraItems: [], folders: [], roots: ROOTS, extraProblems: [], problems: PROBLEMS,
  events: { claude: ['Stop'], codex: ['Interrupt'] }, unreadable: { codex: ['hook'] },
}

it('changes nothing while every agent is on', () => {
  expect(rowsWithout(rows, [])).toBe(rows)
})

it('leaves out what is only about the agent that is off, and keeps a problem that can be about another', () => {
  const left = rowsWithout(rows, [CODEX])
  expect(left).toMatchObject({ off: [CODEX], events: { claude: ['Stop'] }, unreadable: {}, problems: PROBLEMS.slice(1) })
  expect(Object.keys(left.events)).toEqual(['claude'])
  expect(rowsWithout(rows, [{ ...CODEX, id: 'claude' }]).problems).toEqual([PROBLEMS[0], PROBLEMS[3]])
  const window = { files: 1, oldest: null, newest: null }
  expect(usageWithout({ sessions: { claude: 3, codex: 4 }, windows: { claude: window, codex: window } }, ['codex'], ROOTS)).toEqual({ sessions: { claude: 3 }, windows: { claude: window }, problems: undefined })
  expect(usageWithout({ sessions: { claude: 3, codex: 0 }, windows: {}, unreadable: ['claude', 'codex'] }, ['codex'], ROOTS).unreadable).toEqual(['claude'])
})

it('hides sessions, failures and why some are missing', () => {
  const report = {
    sessions: [{ cli: 'claude', id: 'a' }, { cli: 'codex', id: 'b' }], failures: [{ cli: 'codex', key: 'x' }],
    unmeasurable: [{ cli: 'codex', code: 'codex-process-unknown', text: '' }], stats: { logs: 2, truncated: 0 },
  } as unknown as ActivityReport
  expect(activityWithout(report, ['codex'])).toEqual({ ...report, sessions: [report.sessions[0]], failures: [], unmeasurable: [] })
})

it('keeps the files of a move that was cut short', () => {
  const lock = { logs: null, caches: null }
  const scan: CleanScan = { clis: ['claude', 'codex'].map((cli) => ({ cli, logs: { state: 'missing', buckets: [] }, caches: [], locks: lock })), items: [], interrupted: [{ path: '/h/x', files: 2 }] }
  const left = storageWithout(scan, ['codex'], ROOTS)
  expect(left.clis.map((c) => c.cli)).toEqual(['claude'])
  expect(left.interrupted).toHaveLength(1)
})

describe('MCP servers', () => {
  const on: McpCell = { state: 'on', removable: true, switchable: true }
  const missing: McpCell = { state: 'missing', removable: false, switchable: false }
  const server = (name: string, claude: McpCell, codex: McpCell): McpServer => ({
    id: name, name, source: 'user', cells: { claude, codex }, rules: [{ rule: 'mcp__x', verdict: 'allow', scope: 'global', dir: null, whole: true }], runsWithoutAsking: [{ rule: 'mcp__x', dir: null }], differs: true,
  })
  const data: McpRows = { usage: 'ready', rulesRead: false, claudeRead: false, codexRead: true, agents: ['claude', 'codex'], projects: [], problems: [], servers: [server('both', on, on), server('mine', on, missing), server('its', missing, on)] }

  it('drops a server only the agent that is off has, and compares nothing with it', () => {
    const left = mcpWithout(data, ['codex'], ROOTS)
    expect(left.agents).toEqual(['claude'])
    expect(left.servers.map((s) => [s.name, s.cells.codex.state, s.differs, s.runsWithoutAsking.length])).toEqual([['both', 'missing', false, 1], ['mine', 'missing', false, 1]])
    expect(left.claudeRead).toBe(false)
  })

  it('says that the agent that is off has the server too, and drops one the other may only have', () => {
    const unknown: McpCell = { state: 'unknown', removable: false, switchable: false }
    const left = mcpWithout({ ...data, servers: [...data.servers, server('unread', unknown, on)] }, ['codex'], ROOTS)
    expect(left.servers.map((s) => [s.name, s.offHas])).toEqual([['both', 'other'], ['mine', undefined]])
  })

  it('names the agents that are off and hold the server, for the removal the core checks', () => {
    const held: McpCell = { ...on, definition: { transport: 'stdio' } as McpCell['definition'] }
    const left = mcpWithout({ ...data, servers: [server('both', held, held), server('mine', held, missing)] }, ['codex'], ROOTS)
    expect(left.servers.map((s) => [s.name, s.offKeep])).toEqual([['both', ['codex']], ['mine', []]])
  })

  it('drops the rules with Claude Code, and its files that could not be read', () => {
    const left = mcpWithout(data, ['claude'], ROOTS)
    expect(left).toMatchObject({ agents: ['codex'], claudeRead: true, rulesRead: true })
    expect(left.servers.map((s) => [s.name, s.rules, s.runsWithoutAsking])).toEqual([['both', [], []], ['its', [], []]])
  })
})
