import { describe, expect, it } from 'vitest'
import type { CapabilityPreview, CodexPermissions, Rule, RulesSnapshot, RuleScope, Verdict } from '../../src/shared/wire'
import { buildFiles, changesNothing, codexFacts, countRules, filterFiles, findRow, headline, nextVerdict } from '../../src/renderer/src/rules/rule-rows'

const HOME = '/h'
const GLOBAL = `${HOME}/.claude/settings.json`

const rule = (scope: RuleScope, verdict: Verdict, text: string, wide = false): Rule => ({
  id: `${scope}:${verdict}:${text}`,
  verdict,
  rule: text,
  tool: /^[A-Za-z][\w.-]*/.exec(text)?.[0] ?? null,
  specifier: null,
  wide,
})
const codex: CodexPermissions = {
  present: true, model: 'legacy', unrestricted: false, warnings: [], approvalPolicy: null, sandboxMode: null, sandboxWorkspaceWrite: null,
  defaultPermissions: null, profiles: [], projects: [], rules: { files: 0, allow: 0, prompt: 0, forbidden: 0, other: 0, unreadable: 0, folderNotReadable: false }, notReadable: false,
}
function snapshot(scope: RuleScope, dir: string | null, rules: Rule[], over: Partial<RulesSnapshot> = {}): RulesSnapshot {
  const label = scope === 'global' ? '~/.claude/settings.json' : scope === 'local' ? '.claude/settings.local.json' : '.claude/settings.json'
  const cell = (capability: 'read' | 'secrets', name: string) => ({ capability, label: name, state: 'none' as const, rules: rules.filter((r) => r.tool === 'Read') })
  return { projectDirs: [], scope, dir, fileLabel: label, exists: true, problems: [], rules, grid: [cell('read', 'Read files'), cell('secrets', 'Secrets (.env)')], codex, notReadable: false, ...over }
}

describe('buildFiles', () => {
  it('names each file and says what its rules cover', () => {
    const [global, shared, local] = buildFiles([snapshot('global', null, [rule('global', 'allow', 'Read(*)', true), rule('global', 'ask', 'mcp__exa__search'), rule('global', 'deny', 'Skill(x)'), rule('global', 'deny', '???')]), snapshot('project', '/h/w/api', []), snapshot('local', '/h/w/api', [])], GLOBAL)
    expect([global.name, shared.name, local.name]).toEqual(['Global', 'api · shared', 'api · local'])
    expect([global.shownPath, shared.shownPath, local.shownPath]).toEqual([GLOBAL, 'api/.claude/settings.json', 'api/.claude/settings.local.json'])
    expect(global.rows.map((r) => r.covers)).toEqual([['Read files', 'Secrets (.env)'], ['MCP server exa'], ['Skill tool'], ['Not in the form Tool or Tool(pattern)']])
  })

  it('tells projects with one folder name apart by the whole path', () => {
    const files = buildFiles([snapshot('global', null, []), snapshot('project', '/h/work/web', []), snapshot('project', '/h/home/web', [])], GLOBAL)
    expect(files.slice(1).map((f) => f.shownPath)).toEqual(['/h/home/web/.claude/settings.json', '/h/work/web/.claude/settings.json'])
    expect(new Set(files.map((f) => f.key)).size).toBe(3)
  })

  it('does not list the global file again as a project of the home folder', () => {
    const files = buildFiles([snapshot('global', null, [rule('global', 'allow', 'Read', true)]), snapshot('project', HOME, [rule('project', 'allow', 'Read', true)]), snapshot('local', HOME, [])], GLOBAL)
    expect(files.map((f) => f.key)).toEqual(['global:', 'local:/h'])
  })

  it('counts a rule written twice once, and names the project in its problem', () => {
    const [global, bad] = buildFiles([snapshot('global', null, [rule('global', 'allow', 'Read'), rule('global', 'allow', 'Read')]), snapshot('local', '/h/w/api', [], { problems: ['.claude/settings.local.json is not valid JSON.'] })], GLOBAL)
    expect(global.rows).toHaveLength(1)
    expect(bad.known).toBe(false)
    expect(bad.problems).toEqual(['api/.claude/settings.local.json is not valid JSON.'])
  })
})

const files = () =>
  buildFiles(
    [
      snapshot('global', null, [rule('global', 'allow', 'Read(*)', true), rule('global', 'allow', 'Bash(git diff:*)'), rule('global', 'deny', 'Bash', true)]),
      snapshot('project', '/h/w/api', [rule('project', 'allow', 'Read', true)]),
      snapshot('local', '/h/w/api', [], { exists: false }),
      snapshot('project', '/h/w/web', []),
    ],
    GLOBAL,
  )

describe('counts, headline and filters', () => {
  it('counts only a whole tool that is allowed as open', () => {
    const c = countRules(files())
    expect(c).toMatchObject({ all: 4, files: 2, open: 2, openFiles: 2, allow: 3, ask: 0, deny: 1, unknown: false })
    expect(headline(c)).toBe('2 rules in 2 files allow a whole tool without asking')
    expect(headline({ ...c, open: 1, openFiles: 1 })).toBe('1 rule in 1 file allows a whole tool without asking')
    expect(headline({ ...c, open: 0 })).toBe('No rule allows a whole tool without asking')
    expect(headline({ ...c, open: 0, unknown: true })).toBe('No rule in the files Winch could read allows a whole tool without asking')
  })

  it('shows an empty file only without a filter, and never one that does not exist', () => {
    const names = (...args: [Parameters<typeof filterFiles>[1], string]) => filterFiles(files(), ...args).map((s) => `${s.file.name}: ${s.rows.map((r) => r.rule).join(' ')}`)
    expect(names({ kind: 'all' }, '')).toEqual(['Global: Read(*) Bash(git diff:*) Bash', 'api · shared: Read', 'web · shared: '])
    expect(names({ kind: 'open' }, '')).toEqual(['Global: Read(*)', 'api · shared: Read'])
    expect(names({ kind: 'deny' }, '')).toEqual(['Global: Bash'])
    expect(names({ kind: 'file', key: 'project:/h/w/web' }, '')).toEqual(['web · shared: '])
    expect(names({ kind: 'all' }, ' GIT ')).toEqual(['Global: Bash(git diff:*)'])
    expect(names({ kind: 'all' }, 'secrets')).toEqual(['Global: Read(*)', 'api · shared: Read'])
  })

  it('keeps the selection on a rule whose verdict changed, but not between two of them', () => {
    const all = files()
    expect(findRow(all, { file: 'global:', rule: 'Bash', verdict: 'allow' })?.verdict).toBe('deny')
    expect(findRow(all, { file: 'local:/h/w/api', rule: 'Bash', verdict: 'deny' })).toBeNull()
    const both = buildFiles([snapshot('global', null, [rule('global', 'allow', 'Bash'), rule('global', 'deny', 'Bash')])], GLOBAL)
    expect(findRow(both, { file: 'global:', rule: 'Bash', verdict: 'deny' })?.verdict).toBe('deny')
    expect(findRow(both, { file: 'global:', rule: 'Bash', verdict: 'ask' })).toBeNull()
  })
})

describe('a cell write', () => {
  const preview = (replaces: [Verdict, string][], writes: [Verdict, string][]): CapabilityPreview => {
    const list = (all: [Verdict, string][]) => all.map(([verdict, text]) => ({ verdict, rule: text }))
    return { resulting: 'ask', replaces: list(replaces), writes: list(writes), alsoChanges: [] }
  }
  it('changes nothing only when it puts back what it takes', () => {
    expect(changesNothing(preview([['ask', 'WebSearch'], ['ask', 'WebFetch']], [['ask', 'WebFetch'], ['ask', 'WebSearch']]))).toBe(true)
    expect(changesNothing(preview([['ask', 'Read(*)']], [['ask', 'Read']]))).toBe(false)
    expect(changesNothing(preview([], [['ask', 'Read']]))).toBe(false)
  })
  it('never starts on a looser verdict', () => {
    expect((['allow', 'ask', 'deny', 'none'] as const).map(nextVerdict)).toEqual(['ask', 'deny', 'deny', 'ask'])
  })
})

describe('codexFacts', () => {
  const facts = (over: Partial<CodexPermissions>) => Object.fromEntries(codexFacts({ ...codex, ...over }).map((f) => [f.label, f.value]))
  it('says not set for a key that is not there, and not known for a file that was not read', () => {
    expect(facts({})).toEqual({ Approval: 'not set', Sandbox: 'not set', Network: 'not set', 'Trusted projects': '0', 'Command rules': '0 allow · 0 prompt · 0 forbidden' })
    expect(facts({ notReadable: true })).toMatchObject({ Approval: 'not known', Sandbox: 'not known', Network: 'not known', 'Trusted projects': 'not known' })
  })
  it('does not say the network is off when there is no sandbox', () => {
    expect(facts({ unrestricted: true, sandboxMode: 'danger-full-access', sandboxWorkspaceWrite: { networkAccess: false, writableRoots: [] } }).Network).toBe('not limited')
  })
  it('names the profile where Codex uses one', () => {
    expect(facts({ model: 'profiles', defaultPermissions: 'work', profiles: [{ name: 'work', networkFlags: [{ key: 'enabled', value: true }] }] })).toMatchObject({ 'Permission profile': 'work', Network: 'on' })
    expect(facts({ model: 'profiles', defaultPermissions: 'work' })).not.toHaveProperty('Sandbox')
  })
  it('counts the granular switches and leaves unread rule files unknown', () => {
    expect(facts({ approvalPolicy: { granular: [{ key: 'a', value: true }, { key: 'b', value: false }] } }).Approval).toBe('granular · 1 of 2 on')
    expect(facts({ rules: { ...codex.rules, folderNotReadable: true } })['Command rules']).toBe('not known')
  })
})
