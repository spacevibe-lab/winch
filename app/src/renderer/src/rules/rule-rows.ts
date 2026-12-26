// What the Rules page shows (RL1), worked out from one `rules.snapshot` per settings file. Each file stands on its own:
// nothing here says what Claude Code will do once it has read them all.
import type { CapabilityCell, CapabilityPreview, CapabilityState, CodexPermissions, Rule, RuleScope, RulesSnapshot, Verdict, VerdictRule } from '@shared/wire'

export const VERDICTS: { value: Verdict; label: string }[] = [
  { value: 'allow', label: 'Allow' },
  { value: 'ask', label: 'Ask' },
  { value: 'deny', label: 'Deny' },
]
export const STATE_LABEL: Record<CapabilityState, string> = { allow: 'Allow', ask: 'Ask', deny: 'Deny', mixed: 'Mixed', none: 'No rule' }
export const WHOLE_TOOL = 'whole tool, no prompt'

export interface RuleRow {
  key: string
  file: RuleFile
  rule: string
  verdict: Verdict
  wide: boolean
  open: boolean // allows a whole tool, and nothing in the same file asks for or denies that whole tool
  valid: boolean // in the form Tool or Tool(pattern)
  covers: string[] // every capability it counts for, the first one is its main one; else what kind of rule it is
  masked: boolean
}

export interface RuleFile {
  key: string
  scope: RuleScope
  dir: string | null
  name: string // "Global", "acme-api · shared"
  path: string // absolute
  shownPath: string // short, for the list
  exists: boolean
  known: boolean // read completely; else `rows` and `grid` say nothing about it
  problems: string[]
  rows: RuleRow[]
  grid: CapabilityCell[]
}

const base = (dir: string) => dir.split('/').at(-1) ?? dir
// The end of a path that tells it from the others with the same last folder: "work/web" beside "home/web".
function shortName(dir: string, twins: string[]): string {
  const tail = (path: string, n: number) => path.split('/').slice(-n).join('/')
  for (let n = 1; n < dir.split('/').length; n++) if (!twins.some((other) => other !== dir && tail(other, n) === tail(dir, n))) return tail(dir, n)
  return dir
}

function kindOf(rule: Rule): string {
  if (!rule.tool) return 'Not in the form Tool or Tool(pattern)'
  const server = /^mcp__(.+?)(?:__|$)/.exec(rule.tool)
  if (server?.[1].includes('*')) return 'MCP servers by name'
  return server ? `MCP server ${server[1]}` : `${rule.tool} tool`
}

export function buildFiles(snapshots: RulesSnapshot[], globalPath: string): RuleFile[] {
  const files = snapshots
    // A project that is the home folder itself has the global file as its shared one.
    .filter((s) => s.scope === 'global' || `${s.dir}/${s.fileLabel}` !== globalPath)
    // Global first, then the projects by name: the core's order follows their last use, so files would move about.
    .sort((a, b) => (a.dir && b.dir ? base(a.dir).localeCompare(base(b.dir)) || a.dir.localeCompare(b.dir) : Number(!!a.dir) - Number(!!b.dir)))
  // Two projects can share a folder name; then only the whole path tells their files apart.
  const names = new Map<string, Set<string>>()
  for (const { dir } of files) if (dir) names.set(base(dir), (names.get(base(dir)) ?? new Set()).add(dir))
  return files.map((s) => {
    const twins = s.dir ? [...names.get(base(s.dir))!] : []
    const key = `${s.scope}:${s.dir ?? ''}`
    const path = s.dir ? `${s.dir}/${s.fileLabel}` : globalPath
    const file: RuleFile = {
      key,
      scope: s.scope,
      dir: s.dir,
      name: s.dir ? `${shortName(s.dir, twins)} · ${s.scope === 'local' ? 'local' : 'shared'}` : 'Global',
      path,
      shownPath: s.dir && twins.length === 1 ? `${base(s.dir)}/${s.fileLabel}` : path,
      exists: s.exists,
      known: !s.notReadable && s.problems.length === 0,
      problems: s.problems.map((p) => (s.dir && p.startsWith('.claude/') ? `${twins.length === 1 ? base(s.dir) : s.dir}/${p}` : p)),
      rows: [],
      grid: s.grid,
    }
    // A rule written twice under one verdict is one rule: a write takes both.
    const own = [...new Map(s.rules.map((r) => [r.id, r])).values()]
    const held = new Set(own.filter((r) => r.wide && r.verdict !== 'allow').map((r) => r.tool))
    file.rows = own.map((r) => {
      const cells = s.grid.filter((c) => c.rules.some((other) => other.id === r.id)).map((c) => c.label)
      return { key: `${key}:${r.id}`, file, rule: r.rule, verdict: r.verdict, wide: r.wide, open: r.wide && r.verdict === 'allow' && !held.has(r.tool), valid: r.tool !== null, covers: cells.length > 0 ? cells : [kindOf(r)], masked: r.rule.includes('•••') }
    })
    return file
  })
}

// The files the list has a section for. A project's file that does not exist yet is offered only when a rule is added.
export const shownFiles = (files: RuleFile[]) => files.filter((f) => f.scope === 'global' || f.exists || !f.known)

export type RuleFilter = { kind: 'all' | 'open' | Verdict } | { kind: 'file'; key: string }

export interface Section {
  file: RuleFile
  rows: RuleRow[]
}

export function filterFiles(files: RuleFile[], filter: RuleFilter, query: string): Section[] {
  const q = query.trim().toLowerCase()
  const keep = (row: RuleRow) => {
    if (filter.kind === 'open' && !row.open) return false
    if ((filter.kind === 'allow' || filter.kind === 'ask' || filter.kind === 'deny') && row.verdict !== filter.kind) return false
    return !q || [row.rule, row.file.name, ...row.covers].some((text) => text.toLowerCase().includes(q))
  }
  const whole = !q && (filter.kind === 'all' || filter.kind === 'file')
  return shownFiles(files)
    .filter((file) => filter.kind !== 'file' || file.key === filter.key)
    .map((file) => ({ file, rows: file.rows.filter(keep) }))
    .filter(({ rows }) => whole || rows.length > 0)
}

// The sections as they stood, with what each rule says now, while a hand is on the list (`useHands`): a rule that changed its
// verdict keeps its place, one that is gone leaves, and a new one waits. A rule that became one with its twin under the new
// verdict keeps the upper place, where the click was, so that no other rule slides under the pointer.
export function holdSections(shown: Section[], files: RuleFile[]): Section[] {
  return shown.flatMap((s) => {
    const file = files.find((f) => f.key === s.file.key)
    if (!file) return []
    const now = new Map(file.rows.map((r) => [r.key, r]))
    const placed = new Set<string>()
    const rows = s.rows.flatMap((old) => {
      const row = now.get(old.key) ?? file.rows.find((r) => r.rule === old.rule && !placed.has(r.key))
      if (!row || placed.has(row.key)) return []
      placed.add(row.key)
      return [row]
    })
    return [{ file, rows }]
  })
}

export function countRules(files: RuleFile[]) {
  const rows = files.flatMap((f) => f.rows)
  const open = rows.filter((r) => r.open)
  const of = (verdict: Verdict) => rows.filter((r) => r.verdict === verdict).length
  return {
    all: rows.length,
    files: files.filter((f) => f.rows.length > 0).length,
    open: open.length,
    allow: of('allow'),
    ask: of('ask'),
    deny: of('deny'),
    unknown: files.some((f) => !f.known),
  }
}

const some = (n: number, noun: string) => `${n} ${n === 1 ? noun : `${noun}s`}`

// Claude Code skips an allow rule whose * comes before the end of the server's name (its permissions page, 2026-12-24).
export const skippedAllow = (rule: string) => rule.startsWith('mcp__') && (rule.slice(5).split('__')[0].includes('*'))

export const rulesText = (n: number) => some(n, 'rule')

// Where the selection is after a refresh: the same rule, also when its verdict changed.
export interface Selection {
  file: string
  rule: string | null // null: the file itself
  verdict?: Verdict
}
export function findRow(files: RuleFile[], selected: Selection | null): RuleRow | null {
  const own = files.find((f) => f.key === selected?.file)?.rows.filter((r) => r.rule === selected?.rule) ?? []
  return own.find((r) => r.verdict === selected?.verdict) ?? (own.length === 1 ? own[0] : null)
}

// A cell write that would put back exactly what it takes.
export function changesNothing({ replaces, writes }: CapabilityPreview): boolean {
  const set = (rules: { verdict: string; rule: string }[]) => [...new Set(rules.map((r) => `${r.verdict} ${r.rule}`))].sort().join('\n')
  return set(replaces) === set(writes)
}

const STRICTNESS: Record<Verdict, number> = { allow: 0, ask: 1, deny: 2 }

// The asks and denies a cell write would drop with nothing as strict in their place, such as a deny for npm publish when
// Push and deploy is set, or one for Write when Edit files is: the core writes only its fixed rules for a cell. The same
// rule with a looser verdict is what the person chose, so it is not one of them.
export function dropped({ replaces, writes }: CapabilityPreview): VerdictRule[] {
  const inner = (rule: string) => rule.trim().replace(/\(\s*\*?\s*\)$/, '').replace(/:\*\)$/, ' *)').replace(/\)$/, '')
  // "Bash(git push *)" also covers "Bash(git push)" and "Bash(git push origin *)".
  const covers = (wide: string, rule: string) => wide.endsWith('*') && (rule.startsWith(wide.slice(0, -1)) || `${rule} *` === wide)
  const kept = (r: VerdictRule) =>
    writes.some((w) => inner(w.rule) === inner(r.rule) || (STRICTNESS[w.verdict] >= STRICTNESS[r.verdict] && covers(inner(w.rule), inner(r.rule))))
  return replaces.filter((r) => r.verdict !== 'allow' && !kept(r))
}

// The verdict a cell's choice starts on: stricter than today's where there is one, never looser.
export const nextVerdict = (state: CapabilityState): Verdict => (state === 'ask' || state === 'deny' ? 'deny' : 'ask')

export interface CodexFact {
  label: string
  value: string
  open?: boolean // state colour: nothing is held back
}

// The network switch belongs to the workspace-write sandbox; Codex ignores it in the others.
const network = (c: CodexPermissions) => (c.sandboxMode === 'workspace-write' ? (c.sandboxWorkspaceWrite?.networkAccess ? 'on' : 'off') : c.sandboxMode === 'read-only' ? 'off' : c.sandboxWorkspaceWrite?.networkAccess ? 'on in workspace-write' : null)

export function codexFacts(c: CodexPermissions): CodexFact[] {
  const known = (value: string | null | undefined) => (c.notReadable ? 'not known' : (value ?? 'not set'))
  const onOff = (value: unknown) => (value === true ? 'on' : value === false ? 'off' : null)
  const approval = c.approvalPolicy && ('mode' in c.approvalPolicy ? c.approvalPolicy.mode : `granular · ${c.approvalPolicy.granular.filter((g) => g.value).length} of ${c.approvalPolicy.granular.length} on`)
  const profile = c.profiles.find((p) => p.name === c.defaultPermissions)
  const { allow, prompt, forbidden, other, folderNotReadable } = c.rules
  return [
    { label: 'Approval', value: known(approval) },
    ...(c.model === 'legacy' ? [] : [{ label: 'Permission profile', value: known(c.defaultPermissions), open: c.model === 'profiles' && c.unrestricted }]),
    ...(c.model === 'profiles' ? [] : [{ label: 'Sandbox', value: known(c.sandboxMode), open: c.unrestricted }]),
    {
      label: 'Network',
      value: known(c.unrestricted ? 'not limited' : c.model === 'profiles' ? onOff(profile?.networkFlags.find((f) => f.key === 'enabled')?.value) : network(c)),
    },
    { label: 'Trusted projects', value: c.notReadable ? 'not known' : String(c.projects.filter((p) => p.trustLevel === 'trusted').length) },
    { label: 'Command rules', value: folderNotReadable ? 'not known' : `${allow} allow · ${prompt} prompt · ${forbidden} forbidden${other > 0 ? ` · ${other} other` : ''}` },
  ]
}
