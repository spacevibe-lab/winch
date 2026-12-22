// The Remove dialog's plan against what the core really does, on shared, linked and doubled skills and subagents: the plan's paths and
// losers must be the core's, a plan it calls blocked must be refused, and Undo must restore every path.
import { existsSync, lstatSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { CoreConnection } from '../../src/main/core/connection'
import { allCopies, buildItemRows, planRemoval } from '../../src/renderer/src/equipment/item-rows'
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
  'Codex links to the Claude Code link': () => (skill(at('dotfiles', 'foo')), link(at('dotfiles', 'foo'), claude()), link(claude(), codex())),
  'Claude Code links to the Codex link to the shared folder': () => (skill(shared()), link(shared(), codex()), link(codex(), claude())),
  'a link in the shared skills folder of both': () => {
    skill(at('dotfiles', 'foo'))
    link(at('dotfiles', 'foo'), claude())
    rmSync(at('.codex', 'skills'), { recursive: true })
    symlinkSync(at('.claude', 'skills'), at('.codex', 'skills'))
  },
  'Codex links into a pack that both have': () => {
    skill(claude())
    skill(claude('foo') + '/inner', 'inner')
    skill(codex())
    link(claude('foo') + '/inner', codex('inner'))
  },
  'Claude Code links into its own pack': () => (skill(claude()), skill(claude() + '/qa', 'qa'), link(claude() + '/qa', claude('qa')), skill(codex())),
  'only the SKILL.md of Codex is a link': () => (skill(claude()), link(join(claude(), 'SKILL.md'), join(codex(), 'SKILL.md'))),
  'Codex links to the Claude Code link in another case': () => (skill(at('dotfiles', 'foo')), link(at('dotfiles', 'foo'), claude()), link(claude('FOO'), codex())),
  'the Codex skills folder is a Claude Code skill': () => {
    skill(claude())
    skill(claude() + '/foo')
    rmSync(at('.codex', 'skills'), { recursive: true })
    symlinkSync(claude(), at('.codex', 'skills'))
  },
  'the Codex skills folder is reached through a Claude Code link': () => {
    skill(at('dotfiles', 'foo'))
    skill(at('dotfiles', 'foo', 'foo'))
    link(at('dotfiles', 'foo'), claude())
    rmSync(at('.codex', 'skills'), { recursive: true })
    symlinkSync(claude(), at('.codex', 'skills'))
  },
  'a subagent of each agent links into it': () => {
    skill(claude())
    skill(codex())
    writeFileSync(join(claude(), 'r.md'), '---\nname: r\ndescription: d\n---\nBody\n')
    writeFileSync(join(claude(), 's.toml'), 'name = "s"\ndescription = "d"\n')
    link(join(claude(), 'r.md'), at('.claude', 'agents', 'r.md'))
    link(join(claude(), 's.toml'), at('.codex', 'agents', 's.toml'))
  },
  'one that goes along carries another': () => {
    skill(claude())
    skill(codex())
    skill(claude('qa') + '/deep', 'deep')
    link(join(claude(), 'SKILL.md'), join(claude('qa'), 'SKILL.md'))
    link(claude('qa') + '/deep', codex('deep'))
  },
  'a link steps out of it with ..': () => (skill(claude()), skill(claude('bar'), 'bar'), skill(codex()), symlinkSync(claude() + '/../bar', codex('bar'))),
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
  'Codex links to the Claude Code link': () => (subagent(at('dotfiles', 'foo.md')), link(at('dotfiles', 'foo.md'), claudeAgent()), link(claudeAgent(), codexAgent('foo.md'))),
  'a link in the shared agents folder of both': () => {
    subagent(at('dotfiles', 'foo.md'))
    link(at('dotfiles', 'foo.md'), claudeAgent())
    rmSync(at('.codex', 'agents'), { recursive: true })
    symlinkSync(at('.claude', 'agents'), at('.codex', 'agents'))
  },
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
        const copies = allCopies(loadout)
        const plan = planRemoval(row, copies, holders)

        // More agents than asked for only when the core refuses to remove it from the asked ones alone.
        if (plan.agents.length > holders.length) {
          await expect(conn.call('loadout.removeFrom', { id: row.writeId, clis: holders })).rejects.toMatchObject({ status: 409 })
        }
        const call = conn.call('loadout.removeFrom', { id: row.writeId, clis: plan.agents, expect: { name: row.name, paths: plan.paths, stillHave: plan.stillHave } })
        if (plan.blocked) {
          await expect(call).rejects.toMatchObject({ code: -32000 })
          expect(plan.paths.every(present)).toBe(true)
          return
        }
        const { entry, lost, stillHave } = (await call) as { entry: JournalEntryRef; lost: string[]; stillHave: string[] }
        expect([...plan.lost].sort()).toEqual([...lost].sort())
        expect(plan.paths.filter(present)).toEqual([])
        expect([...plan.stillHave].sort()).toEqual([...stillHave].sort())
        // Every other copy, in any row, still leads to its file.
        const broken = copies.members.filter((m) => !plan.paths.includes(m.path) && !existsSync(m.id.includes(':agent:') ? m.path : join(m.path, 'SKILL.md')))
        expect(broken.map((m) => m.path)).toEqual([])
        await conn.call('journal.undo', { id: entry.id })
        expect(plan.paths.every(present)).toBe(true)
      })
    }
  }
})

it('the core refuses a removal that is no longer the one shown', async () => {
  skill(claude())
  skill(codex())
  const { clis } = (await conn.call('clis.registry')) as { clis: RegistryAgent[] }
  const loadout = (await conn.call('loadout.rows')) as LoadoutRows
  const row = buildItemRows(loadout, clis, 'skill').find((r) => r.name === 'foo')!
  const { paths, stillHave } = planRemoval(row, allCopies(loadout), ['claude'])
  expect(stillHave).toEqual(['codex'])
  rmSync(codex(), { recursive: true })
  const call = conn.call('loadout.removeFrom', { id: row.writeId, clis: ['claude'], expect: { name: row.name, paths, stillHave } })
  await expect(call).rejects.toMatchObject({ status: 409 })
  expect(present(claude())).toBe(true)
})
