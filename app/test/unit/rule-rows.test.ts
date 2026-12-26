import { describe, expect, it } from 'vitest'
import type { CapabilityPreview, CodexPermissions, Rule, RulesSnapshot, RuleScope, Verdict } from '../../src/shared/wire'
import { buildFiles, changesNothing, codexFacts, countRules, dropped, filterFiles, findRow, holdSections, nextVerdict, skippedAllow } from '../../src/renderer/src/rules/rule-rows'
import { readAll } from '../../src/renderer/src/rules/use-rules'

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
    expect(files.slice(1).map((f) => f.name)).toEqual(['home/web · shared', 'work/web · shared'])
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

describe('counts and filters', () => {
  it('counts only a whole tool that is allowed as open', () => {
    const c = countRules(files())
    expect(c).toMatchObject({ all: 4, files: 2, open: 2, allow: 3, ask: 0, deny: 1, unknown: false })
  })

  it('does not call a tool open that the same file denies or asks for as a whole', () => {
    const both = [rule('global', 'allow', 'Bash', true), rule('global', 'deny', 'Bash(*)', true), rule('global', 'allow', 'Read', true)]
    expect(buildFiles([snapshot('global', null, both)], GLOBAL)[0].rows.map((r) => r.open)).toEqual([false, false, true])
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
  it('names the rules that would go with nothing in their place', () => {
    const push: [Verdict, string][] = [['deny', 'Bash(git push *)'], ['deny', 'Bash(vercel *)']]
    const lost = (...rules: string[]) => dropped(preview(rules.map((r) => ['deny', r]), push)).map((r) => r.rule)
    expect(lost('Bash(git push:*)', 'Bash(git push)', 'Bash(git push origin main)', 'Bash(vercel --prod:*)')).toEqual([])
    expect(lost('Bash(git push:*)', 'Bash(npm publish:*)', 'Bash(vercelx)')).toEqual(['Bash(npm publish:*)', 'Bash(vercelx)'])
    const secrets = dropped(preview([['deny', 'Read(**/.env)'], ['deny', 'Read(./.env.local)']], [['ask', 'Read(./.env)'], ['ask', 'Read(./.env.*)']]))
    expect(secrets.map((r) => r.rule)).toEqual(['Read(**/.env)', 'Read(./.env.local)'])
    const force: [Verdict, string][] = [['allow', 'Bash(git push:*)'], ['deny', 'Bash(git push --force:*)']]
    expect(dropped(preview(force, [['allow', 'Bash(git push *)']])).map((r) => r.rule)).toEqual(['Bash(git push --force:*)'])
    expect(dropped(preview(force, [['deny', 'Bash(git push *)']]))).toEqual([])
    expect(dropped(preview([['deny', 'Write'], ['allow', 'MultiEdit'], ['deny', 'Edit(*)']], [['ask', 'Edit']])).map((r) => r.rule)).toEqual(['Write'])
    expect(dropped(preview([['allow', 'Read(*)'], ['allow', 'Read']], [['ask', 'Read']]))).toEqual([])
  })
  it('never starts on a looser verdict', () => {
    expect((['allow', 'ask', 'deny', 'none'] as const).map(nextVerdict)).toEqual(['ask', 'deny', 'deny', 'ask'])
  })
})

it('knows the MCP allow rules Claude Code skips', () => {
  expect(['mcp__*', 'mcp__git*__x', 'mcp__exa__*', 'mcp__exa', 'Bash(mcp__*)'].map(skippedAllow)).toEqual([true, true, false, false, false])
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
  it('marks the setting that takes the sandbox away', () => {
    const open = (over: Partial<CodexPermissions>) => codexFacts({ ...codex, unrestricted: true, ...over }).filter((f) => f.open).map((f) => f.label)
    expect(open({ model: 'profiles', defaultPermissions: ':danger-full-access' })).toEqual(['Permission profile'])
    expect(open({ model: 'both', defaultPermissions: ':read-only', sandboxMode: 'danger-full-access' })).toEqual(['Sandbox'])
    expect(facts({ unrestricted: true, model: 'profiles', defaultPermissions: ':danger-full-access' }).Network).toBe('not limited')
  })
  it('says the network switch only of the sandbox it belongs to', () => {
    const on = { networkAccess: true, writableRoots: [] }
    expect(facts({ sandboxMode: 'workspace-write', sandboxWorkspaceWrite: on }).Network).toBe('on')
    expect(facts({ sandboxMode: 'read-only', sandboxWorkspaceWrite: on }).Network).toBe('off')
    expect(facts({ sandboxWorkspaceWrite: on }).Network).toBe('on in workspace-write')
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

describe('readAll', () => {
  const read = (answer: (scope: string, dir: string) => Promise<RulesSnapshot>) =>
    readAll(async (scope, dir) => (dir ? answer(scope, dir) : snapshot('global', null, [], { projectDirs: ['/h/a', '/h/b'] })))
  const own = (scope: string, dir: string) => snapshot(scope as RuleScope, dir, [])

  it('leaves out a project that is gone, and fails on any other error', async () => {
    const files = await read(async (scope, dir) => {
      if (dir === '/h/b') throw { status: 404, message: 'gone' }
      return own(scope, dir)
    })
    expect(files.map((f) => `${f.scope}:${f.dir}`)).toEqual(['global:null', 'project:/h/a', 'local:/h/a'])
    await expect(read(async () => Promise.reject({ status: 500, message: 'no' }))).rejects.toMatchObject({ status: 500 })
  })
  it('does not take the global file for a project the core no longer lists', async () => {
    expect(await read(async (scope, dir) => (dir === '/h/b' ? snapshot('global', null, []) : own(scope, dir)))).toHaveLength(3)
  })
})

it('holds the rules in place while a hand is on the list', () => {
  const build = (...rules: Rule[]) => buildFiles([snapshot('global', null, rules)], GLOBAL)
  const [a, b, bAsk, c] = [rule('global', 'allow', 'a'), rule('global', 'allow', 'b'), rule('global', 'ask', 'b'), rule('global', 'allow', 'c')]
  const held = (before: Rule[], after: Rule[], filter: 'all' | 'allow' = 'all') =>
    holdSections(filterFiles(build(...before), { kind: filter }, ''), build(...after)).flatMap((s) => s.rows.map((r) => `${r.rule} ${r.verdict}`))
  // A changed verdict stays, also under a filter that no longer has it; a new rule waits; one that is gone leaves.
  expect(held([a, b, c], [a, c, bAsk], 'allow')).toEqual(['a allow', 'b ask', 'c allow'])
  expect(held([a, b], [c, b])).toEqual(['b allow'])
  // A rule under two verdicts is two rows, and one never shows twice.
  expect(held([a, b, bAsk], [a, b, bAsk])).toEqual(['a allow', 'b allow', 'b ask'])
  // Made one with its twin, it keeps the place of the click, also where the filter hid the twin.
  expect(held([b, c, bAsk], [c, bAsk])).toEqual(['b ask', 'c allow'])
  expect(held([b, c, bAsk], [c, bAsk], 'allow')).toEqual(['b ask', 'c allow'])
  expect(holdSections(filterFiles(build(a), { kind: 'all' }, ''), [])).toEqual([])
})
