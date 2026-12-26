import { expect, it } from 'vitest'
import type { FoundAgent, LoadoutRows, RegistryAgent, UsageResult } from '../../src/shared/wire'
import { agentRows, notRead, withOff } from '../../src/renderer/src/agents/agent-rows'

const supports = { skill: true, agent: true, hook: true, rule: true, logs: true, limits: true }
const registry: RegistryAgent[] = [{ id: 'claude', name: 'Claude Code', supports }, { id: 'codex', name: 'Codex', supports }]
const found: FoundAgent[] = [{ id: 'claude', name: 'Claude Code', state: 'absent' }, { id: 'codex', name: 'Codex', state: 'absent' }]
const rows: LoadoutRows = { usage: 'ready', items: [], hooks: [], events: {}, extraItems: [], problems: [], extraProblems: [], folders: [], roots: { claude: '/h/.claude', codex: '/h/.codex' } }
const usage: UsageResult = { sessions: { claude: 0, codex: 0 }, windows: { claude: { files: 0, oldest: null, newest: null }, codex: { files: 0, oldest: null, newest: null } } }

it('never shows an agent it could not read as absent or as empty', () => {
  const [claude, codex] = agentRows({ ...rows, unreadable: { claude: ['skill', 'agent', 'hook'] } }, registry, found, usage, false)
  expect(claude.place).toBe('folder')
  expect(Object.values(claude.figures).map((f) => f.value)).toEqual([null, null, null, 0])
  expect(codex.place).toBe('absent')
})

it('never shows logs it could not read as no sessions, and says when a count can be too low', () => {
  const sessions = (over: Partial<UsageResult>) => agentRows(rows, registry, found, { ...usage, ...over }, false).map((r) => r.figures.activity)
  expect(sessions({ unreadable: ['codex'] })).toEqual([{ value: 0, partial: false, why: null }, { value: null, partial: true, why: 'Not known: some files could not be read' }])
  expect(sessions({ sessions: { claude: 3, codex: 0 }, unreadable: ['claude'] })[0]).toEqual({ value: 3, partial: true, why: null })
})

it('says that the sessions are still being counted', () => {
  expect(agentRows(rows, registry, found, null, true)[0].figures.activity).toEqual({ value: null, partial: false, why: 'Scanning the session logs' })
})

it('tells a program from a folder that can be left over', () => {
  const [claude, codex] = agentRows(rows, registry, [{ ...found[0], state: 'program', program: '/h/.local/bin/claude' }, { ...found[1], state: 'folderOnly', folder: '/h/.codex' }], usage, false)
  expect([claude.place, codex.place]).toEqual(['here', 'folder'])
})

it('lists an agent the core does not read by what was found of it, never twice', () => {
  const later: FoundAgent[] = [
    { id: 'qwen', name: 'Qwen Code', state: 'program', program: '/h/.bun/bin/qwen', folder: '/h/.qwen' },
    { id: 'goose', name: 'Goose', state: 'folderOnly', folder: '/h/.config/goose' },
    { id: 'cline', name: 'Cline CLI', state: 'absent' },
  ]
  expect(notRead([...found, ...later], registry)).toEqual([
    { id: 'qwen', name: 'Qwen Code', path: '/h/.bun/bin/qwen', place: 'here' },
    { id: 'goose', name: 'Goose', path: '/h/.config/goose', place: 'folder' },
    { id: 'cline', name: 'Cline CLI', path: null, place: 'absent' },
  ])
})

it('keeps the row of an agent that is off in its place, without figures', () => {
  const [claude, codex] = registry
  const list = withOff({ ...rows, off: [claude] }, [codex], [claude], [{ ...found[0], state: 'program' }, found[1]], usage, false)
  expect(list.map((r) => [r.agent.id, r.place, r.figures === null])).toEqual([['claude', 'here', true], ['codex', 'absent', false]])
})
