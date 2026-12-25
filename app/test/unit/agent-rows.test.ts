import { expect, it } from 'vitest'
import type { LoadoutRows, RegistryAgent, UsageResult } from '../../src/shared/wire'
import { agentRows } from '../../src/renderer/src/agents/agent-rows'

const supports = { skill: true, agent: true, hook: true, rule: true, logs: true, limits: true }
const registry: RegistryAgent[] = [{ id: 'claude', name: 'Claude Code', supports }, { id: 'codex', name: 'Codex', supports }]
const rows: LoadoutRows = { usage: 'ready', items: [], hooks: [], events: {}, extraItems: [], problems: [], extraProblems: [], folders: [], roots: { claude: '/h/.claude', codex: '/h/.codex' } }
const usage: UsageResult = { sessions: { claude: 0, codex: 0 }, windows: { claude: { files: 0, oldest: null, newest: null }, codex: { files: 0, oldest: null, newest: null } } }

it('never shows an agent it could not read as absent or as empty', () => {
  const [claude, codex] = agentRows({ ...rows, unreadable: { claude: ['skill', 'agent', 'hook'] } }, registry, usage, false)
  expect(claude.onMac).toBe(true)
  expect(Object.values(claude.figures).map((f) => f.value)).toEqual([null, null, null, null])
  expect(codex.onMac).toBe(false)
})

it('says that the sessions are still being counted', () => {
  expect(agentRows(rows, registry, null, true)[0].figures.activity).toEqual({ value: null, partial: false, why: 'Scanning the session logs' })
})
