// The Remove dialog's plan against what the core really does, on shared, linked and doubled skills and subagents: the plan's paths and
// losers must be the core's, a plan it calls blocked must be refused, and Undo must restore every path.
import { existsSync, lstatSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { CoreConnection } from '../../src/main/core/connection'
import { allMembers, buildItemRows, planRemoval } from '../../src/renderer/src/equipment/item-rows'
import type { JournalEntryRef, LoadoutRows, RegistryAgent } from '../../src/shared/wire'
import { coreBinary, makeFixtureHome, type FixtureHome } from '../fixture'

let home: FixtureHome
let conn: CoreConnection
const at = (...p: string[]) => join(home.dir, ...p)
const present = (path: string) => existsSync(path) || Boolean(lstatSync(path, { throwIfNoEntry: false }))

function skill(folder: string, name: string | null = 'foo') {
  mkdirSync(folder, { recursive: true })
  writeFileSync(join(folder, 'SKILL.md'), `---\n${name ? `name: ${name}\n` : ''}description: ${folder.slice(-9)}\n---\nBody\n`)
}
function link(target: string, path: string) {
  mkdirSync(join(path, '..'), { recursive: true })
  symlinkSync(target, path)
}

beforeEach(() => {
  home = makeFixtureHome()
  conn = new CoreConnection({ binary: coreBinary(), env: home.env, client: { name: 'winch-test', version: '0' } })
})
afterEach(() => {
  conn.close()
  home.remove()
})

const claude = (n = 'foo') => at('.claude', 'skills', n)
const codex = (n = 'foo') => at('.codex', 'skills', n)
const shared = (n = 'foo') => at('.agents', 'skills', n)

const LAYOUTS: Record<string, () => void> = {
  'one copy each': () => (skill(claude()), skill(codex())),
  'only Claude Code': () => skill(claude()),
  'Codex links to the Claude Code copy': () => (skill(claude()), link(claude(), codex())),
  'Claude Code links to the shared folder': () => (skill(shared()), link(shared(), claude())),
  'both link to the shared folder': () => (skill(shared()), link(shared(), claude()), link(shared(), codex())),
  'Codex has two copies': () => (skill(codex()), skill(shared())),
  'two folders of Claude Code share a name': () => (skill(claude()), skill(claude('a-foo-old'))),
  'both link to a folder no agent reads': () => (skill(at('dotfiles', 'foo')), link(at('dotfiles', 'foo'), claude()), link(at('dotfiles', 'foo'), codex())),
  'Codex reads the file under another name': () => (skill(claude(), null), link(claude(), codex('bar'))),
  'a project links to it': () => (skill(claude()), link(claude(), at('work', 'spacevibe-bench', '.claude', 'skills', 'foo'))),
  'the Codex skills folder is the Claude Code one': () => {
    skill(claude())
    rmSync(at('.codex', 'skills'), { recursive: true })
    symlinkSync(at('.claude', 'skills'), at('.codex', 'skills'))
  },
}

function subagent(path: string, name: string | null = 'foo') {
  mkdirSync(join(path, '..'), { recursive: true })
  const toml = path.endsWith('.toml')
  const head = name ? (toml ? `name = "${name}"\n` : `name: ${name}\n`) : ''
  writeFileSync(path, toml ? `${head}description = "D"\ndeveloper_instructions = "Body"\n` : `---\n${head}description: D\n---\nBody\n`)
}
const claudeAgent = (n = 'foo.md') => at('.claude', 'agents', n)
const codexAgent = (n = 'foo.toml') => at('.codex', 'agents', n)

const AGENT_LAYOUTS: Record<string, () => void> = {
  'one file each': () => (subagent(claudeAgent()), subagent(codexAgent())),
  'only Claude Code': () => subagent(claudeAgent()),
  'only Codex': () => subagent(codexAgent()),
  'Codex links to the Claude Code file': () => (subagent(claudeAgent()), link(claudeAgent(), codexAgent('foo.md'))),
  'Claude Code links to the Codex file': () => (subagent(codexAgent()), link(codexAgent(), claudeAgent('foo.toml'))),
  'both link to a folder no agent reads': () => (subagent(at('dotfiles', 'foo.md')), link(at('dotfiles', 'foo.md'), claudeAgent()), link(at('dotfiles', 'foo.md'), codexAgent('foo.md'))),
  'two files of Claude Code share a name': () => (subagent(claudeAgent()), subagent(claudeAgent('a-foo-old.md'))),
  'Codex reads the file under another name': () => (subagent(claudeAgent(), null), link(claudeAgent(), codexAgent('bar.md'))),
  'a project links to it': () => (subagent(claudeAgent()), link(claudeAgent(), at('work', 'spacevibe-bench', '.claude', 'agents', 'foo.md'))),
  'the Codex agents folder is the Claude Code one': () => {
    subagent(claudeAgent())
    rmSync(at('.codex', 'agents'), { recursive: true })
    symlinkSync(at('.claude', 'agents'), at('.codex', 'agents'))
  },
}

const CASES = [
  ...Object.entries(LAYOUTS).map(([name, build]) => ({ kind: 'skill' as const, name, build })),
  ...Object.entries(AGENT_LAYOUTS).map(([name, build]) => ({ kind: 'agent' as const, name, build })),
]

describe('planRemoval says what loadout.removeFrom does', () => {
  for (const { kind, name, build } of CASES) {
    for (const asked of [['claude'], ['codex'], ['claude', 'codex']]) {
      it(`${kind}, ${name}: ${asked.join(' and ')}`, async () => {
        build()
        const { clis } = (await conn.call('clis.registry')) as { clis: RegistryAgent[] }
        const loadout = (await conn.call('loadout.rows')) as LoadoutRows
        const row = buildItemRows(loadout, clis, kind).find((r) => r.name === 'foo' && !r.project)!
        expect(row).toBeDefined()
        const holders = asked.filter((id) => row.members.some((m) => m.readers.includes(id)))
        if (holders.length === 0) return // the dialog does not offer an agent without the item
        const plan = planRemoval(row, allMembers(loadout, kind), holders)

        // More agents than asked for only when the core refuses to remove it from the asked ones alone.
        if (plan.agents.length > holders.length) {
          await expect(conn.call('loadout.removeFrom', { id: row.writeId, clis: holders })).rejects.toMatchObject({ status: 409 })
        }
        const call = conn.call('loadout.removeFrom', { id: row.writeId, clis: plan.agents })
        if (plan.blocked) {
          await expect(call).rejects.toMatchObject({ code: -32000 })
          expect(plan.paths.every(present)).toBe(true)
          return
        }
        const { entry, lost } = (await call) as { entry: JournalEntryRef; lost: string[] }
        expect([...plan.lost].sort()).toEqual([...lost].sort())
        expect(plan.paths.filter(present)).toEqual([])
        for (const m of row.members) if (!plan.paths.includes(m.path)) expect(present(m.path)).toBe(true)
        await conn.call('journal.undo', { id: entry.id })
        expect(plan.paths.every(present)).toBe(true)
      })
    }
  }
})
