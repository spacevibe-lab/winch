// The part of the core's wire types (docs/internals/core-protocol.md, "Wire types") the renderer reads.
export type ItemKind = 'skill' | 'agent'

export interface RegistryAgent {
  id: string
  name: string
  supports: { skill: boolean; agent: boolean; hook: boolean; rule: boolean; logs: boolean; limits: boolean }
}

// A skill's or subagent's cell: `counted` carries sessions. A hook's counts runs (HookCell).
export type ItemCell =
  | { state: 'counted'; sessions: number; days: string[]; last: string | null; note?: string }
  | { state: 'unmeasurable'; reason: string }
  | { state: 'scanning' | 'missing' | 'unknown' | 'notSupported' }

export interface HookDay {
  day: string // YYYY-MM-DD, a UTC date
  runs: number
  errors: number
}

export type HookCell =
  // `runs` and `errors` are lifetime counts inside the scanned logs; `last7Days` lists 7 days, oldest first.
  | { state: 'counted'; runs: number; errors: number; errorsLast7Days: number; last7Days: HookDay[]; last: string | null; note?: string }
  | { state: 'unmeasurable'; reason: string }
  | { state: 'scanning' | 'missing' | 'unknown' | 'notSupported' }

export interface InventoryHook {
  id: string // a hook written twice in one file has one id
  cli: string
  event: string
  matcher: string | null
  command: string // credentials masked
  async: boolean
  owner: string // "user" or a plugin name
  removable: boolean
  dead: boolean // it names scripts and none of them exists
  paths: string[] // the absolute script paths the command names
  hash: string // event plus raw command: the identity the logs use
  file: string
  scope: 'global' | 'project'
  project: string | null
  key: string // project and hash: it does not hold the matcher
  cliCells: Record<string, HookCell>
}

export interface InventoryItem {
  id: string
  cli: string
  kind: ItemKind
  name: string
  entry: string // the folder's name for a skill, which can differ from `name`
  description: string
  path: string
  owner: string // "user", "link" or a plugin name
  removable: boolean
  scope: 'global' | 'project'
  project: string | null
  key: string
  cliCells: Record<string, ItemCell>
  folder: string
  realPath: string
  trail?: string[] // when a link is met on the way to its file: its own place, the other links, the file
}

export interface Folder {
  path: string
  realPath: string
  trail?: string[] // when a link is met on the way: every such link, then the folder
  kind: ItemKind | 'hook'
  readBy: string[]
  ownedBy: string
  copyTarget: boolean
  /** Files of an agents folder that its agent does not load: no items, but a copy cannot take their place. */
  ignored?: string[]
}

export interface LoadoutRows {
  usage: 'scanning' | 'ready'
  items: InventoryItem[]
  hooks: InventoryHook[]
  events: Record<string, string[]> // the hook events each agent has
  extraItems: InventoryItem[]
  problems: string[]
  extraProblems: string[]
  folders: Folder[]
  unreadable?: Record<string, Folder['kind'][]> // by agent: the kinds some of whose folders or files could not be read
  roots: Record<string, string>
}

export interface UsageResult {
  sessions: Record<string, number>
  windows: Record<string, { files: number; oldest: string | null; newest: number | null }>
  problems?: string[]
}

export interface JournalEntryRef {
  id: string
  at: string
  label: string
  undone: boolean
  count: number
}

export type Verdict = 'allow' | 'ask' | 'deny'
export type Capability = 'read' | 'edit' | 'run' | 'network' | 'push' | 'secrets'
export type CapabilityState = Verdict | 'mixed' | 'none'
export type RuleScope = 'global' | 'project' | 'local'

export interface Rule {
  id: string // "<scope>:<verdict>:<rule>": it does not name the project
  verdict: Verdict
  rule: string // credentials masked; a write takes this text back
  tool: string | null // null when the text is not a rule
  specifier: string | null
  wide: boolean // it covers a whole tool, under any verdict
}

export interface CapabilityCell {
  capability: Capability
  label: string
  state: CapabilityState
  rules: Rule[]
}

export interface CodexPermissions {
  present: boolean
  model: 'legacy' | 'profiles' | 'both'
  unrestricted: boolean
  warnings: string[]
  approvalPolicy: { mode: string } | { granular: { key: string; value: boolean }[] } | null
  sandboxMode: string | null
  sandboxWorkspaceWrite: { networkAccess: boolean | null; writableRoots: string[] } | null
  defaultPermissions: string | null
  profiles: { name: string; networkFlags: { key: string; value: boolean | string | number }[] }[]
  projects: { path: string; trustLevel: string | null }[]
  rules: { files: number; allow: number; prompt: number; forbidden: number; other: number; unreadable: number; folderNotReadable: boolean }
  notReadable: boolean // every setting is unknown, not the defaults
}

export interface RulesSnapshot {
  projectDirs: string[]
  scope: RuleScope // the file that was read: "global" when the asked project is not known
  dir: string | null
  fileLabel: string
  exists: boolean
  problems: string[]
  rules: Rule[]
  grid: CapabilityCell[]
  codex: CodexPermissions
  notReadable: boolean // rules and grid are unknown, not empty
}

export interface VerdictRule {
  verdict: Verdict
  rule: string
}

export interface CapabilityPreview {
  resulting: CapabilityState
  replaces: VerdictRule[]
  writes: VerdictRule[]
  alsoChanges: { capability: Capability; label: string; from: CapabilityState; to: CapabilityState }[]
}

export interface RuleCheck {
  valid: boolean
  message: string | null // the sentence a write would refuse with
  wide: boolean
}

export type SessionState = 'running' | 'waiting' | 'idle' | 'ended' | 'unmeasurable'

export interface ActivitySession {
  cli: string
  id: string // a session or thread id; a Codex process with no thread yet is "pid:<n>:<start>", or ":unknown" when it cannot be stopped
  title: string
  project: string | null
  pid: number
  state: SessionState
  stateReason: string
  reasonCode: string | null
  currentTool: { name: string; target: string } | null // target: credentials masked; empty when the tool has none
  ageMs: number | null
  lastWriteAgoMs: number | null
  cost: { usd: number; estimated: boolean } | null // at API rates, not what a subscription charges
  costNote: string | null
}

export interface ActivityFailure {
  kind: 'command' | 'hook'
  cli: string
  key: string
  title: string // the command: credentials masked, cut at 120 characters
  count: number
  exit: number | null
  reason: string
  projects: string[]
  sessions: number
  first: string | null
  last: string | null
  laterPass: string | null // the first pass after the last failure; it does not say that anything was fixed
  hook: { hash: string; event: string } | null
}

export interface ActivityReport {
  sessions: ActivitySession[]
  failures: ActivityFailure[]
  unmeasurable: { cli: string; code: string; text: string }[]
  stats: { logs: number; truncated: number }
}

export type LogAge = 30 | 90 | 180

export interface CleanLock {
  reason: 'sessions' | 'processes' | 'processUnknown'
  sessions: string[] // the ids of the Activity sessions that hold it
  message: string
}

export interface CleanScan {
  clis: {
    cli: string
    logs: { state: 'measured' | 'missing' | 'unreadable'; buckets: { olderThanDays: LogAge; files: number; bytes: number }[] } // only ages with a log; each one holds the older ages too
    caches: { id: string; path: string; entries: number; files: number; bytes: number }[]
    locks: { logs: CleanLock | null; caches: CleanLock | null }
  }[]
  items: { key: string; bytes: number }[]
  problems?: string[]
}

export interface CleanMoveResult {
  entry: JournalEntryRef | null
  moved: { files: number; bytes: number }
  groups: { id: string; moved: { files: number; bytes: number }; stayed: number; reason: string | null }[] // "logs:<cli>" or a cache id
  cancelled: boolean
  trash: string | null
}

export interface CleanProgress {
  id: number | string
  phase: 'reading' | 'moving'
  done: number
  total: number
  bytes: number
}

export interface LimitsWindow {
  id: string
  minutes: number | null // its length, null when the record names none
  scope: string | null // the one model it is about
  usedPercent: number // used, never left; it can pass 100
  resetsAt: number // seconds since 1970, as every time of `limits.read`
  active: boolean // false when the agent marks it as not applying now
  current: boolean // its reset was still ahead when the core read it
}

export interface LimitsEntry {
  cli: string // "gemini" too, which the registry does not list
  state: 'measured' | 'notRecorded' | 'unreadable' | 'notMeasurable' | 'notInstalled'
  plan: string | null
  source: 'claudeCache' | 'claudeStatusline' | null
  at: number | null // when the record was taken
  windows: LimitsWindow[]
}

export interface LimitsResult {
  limits: LimitsEntry[]
  statusline: { at: number | null }
}

export interface UsageAmount {
  usd: number | null // an estimate at API rates over the tokens with a price; null when none has one, never 0 for them
  tokens: number
  unpricedTokens: number // the part of `tokens` that `usd` leaves out
  sessions: number
}

export interface UsageRow extends UsageAmount {
  key: string
  name: string | null // null for the use whose project is not known
  path: string | null
  clis: (UsageAmount & { cli: string })[] // only the agents that used something
  lastAt: number | null // ms
}

export interface TokensQueryResult {
  from: string // YYYY-MM-DD
  to: string
  scannedAt: number | null // null when no scan has ever finished: nothing has been read yet
  since: string | null // the first day the history knows of: before it nothing is known, which is not the same as no use
  total: UsageRow
  days: UsageRow[] // every day of the period, oldest first
  projects: UsageRow[] // by cost, then by tokens
  models: UsageRow[]
  unpricedModels: string[]
  datedByStart: number // logs Clean moved before the history read them, counted on the day they began
  undatedTokens: number // tokens whose records name no time, in no period
  problems: string[]
}

export interface TokensScanResult {
  logs: number
  read: number
  unreadable: number
  scannedAt: number
}
