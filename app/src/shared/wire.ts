// The part of the core's wire types (docs/internals/core-protocol.md, "Wire types") the renderer reads.
export type ItemKind = 'skill' | 'agent'

export interface RegistryAgent {
  id: string
  name: string
  supports: { skill: boolean; agent: boolean; hook: boolean; rule: boolean; logs: boolean; limits: boolean }
}

// What the core found on this Mac of each agent Winch is built for. A folder with no program can be left over from an
// agent that was removed, so it is not said to be here.
export interface FoundAgent {
  id: string
  name: string
  state: 'program' | 'folderOnly' | 'commandOnly' | 'absent'
  program?: string
  folder?: string
}

export interface Registry {
  clis: RegistryAgent[]
  found: FoundAgent[]
  foundProblems: string[] // the folders the core could not look into
  off: string[] // the agents of `clis` the person turned off
  offProblem?: string // why that list could not be read; nothing is off then
}

// A skill's or subagent's cell: `counted` carries sessions. A hook's counts runs (HookCell).
export type ItemCell =
  | { state: 'counted'; sessions: number; days: string[]; last: string | null; note?: string }
  | { state: 'unmeasurable'; reason: string; partial?: boolean } // partial: some logs could not be read, so it may have run
  | { state: 'scanning' | 'missing' | 'unknown' | 'notSupported' }

export interface HookDay {
  day: string // YYYY-MM-DD, a UTC date
  runs: number
  errors: number
}

export type HookCell =
  // `runs` and `errors` are lifetime counts inside the scanned logs; `last7Days` lists 7 days, oldest first.
  | { state: 'counted'; runs: number; errors: number; errorsLast7Days: number; last7Days: HookDay[]; last: string | null; note?: string }
  | { state: 'unmeasurable'; reason: string; partial?: boolean }
  | { state: 'scanning' | 'missing' | 'unknown' | 'notSupported' }

// The agent does not run the hook: all its hooks are off, this one is, or Codex waits for the person to review it.
export interface HookOff {
  why: 'all' | 'hook' | 'untrusted'
  file: string // the settings file that says so, or where the review would be kept
  runsIn?: string[] // projects that turn hooks on again
}

export interface InventoryHook {
  id: string // a hook written twice in one file has one id
  cli: string
  event: string
  matcher: string | null
  command: string // credentials masked, characters that do not show written as ⟨U+…⟩
  hides?: ('code' | 'chars')[] // something that may run was masked too; there are such characters
  off?: HookOff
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
  unreadable?: string[] // the agents with logs that could not be read: their counts can be too low
}

export interface JournalEntryRef {
  id: string
  at: string
  label: string
  undone: boolean
  count: number
}

// `mcp.rows` (docs/internals/mcp.md). No env or header value, and no secret the core recognises in a command or an
// address, is in here.
export type McpAgent = 'claude' | 'codex'

export type McpState =
  | 'on'
  | 'off' // Codex: turned off. Claude Code: a local server turned off in its own project
  | 'waiting' // a shared project server nobody approved yet
  | 'rejected' // a shared project server turned down in Claude Code's settings
  | 'skipped' // Claude Code does not load it: `McpCell.skipped` says why
  | 'missing'
  | 'unknown' // the agent's file could not be read
  | 'notRead' // Winch does not read this agent's project servers

export interface McpHidden {
  kind: 'env' | 'header'
  name: string
  from?: string // the environment variable it is read from: then the file holds no value
}

export interface McpDefinition {
  transport: 'stdio' | 'http' | 'sse' | 'ws' | 'unknown'
  command?: string // local: the program and the package, image or script it runs
  hiddenArgs?: number // how many arguments `command` leaves out
  url?: string // remote: the scheme, the host and a path of well-known words
  urlHidden?: boolean // the address holds more than `url`
  host?: string
  hidden: McpHidden[]
  scriptMissing: string[] // the script paths it names, when none of them exists; else empty
}

// What a copy to this agent would do, on a cell that is `missing`.
export type McpCopy =
  | { ok: true; carries: number; drops: string[]; signIn: boolean } // drops: names of settings the copy leaves out
  | { ok: false; reason: string }

export interface McpCell {
  state: McpState
  file?: string // absolute path of the file it is in, or a copy would go to
  definition?: McpDefinition // when the agent has the server
  use?: 'counted' | 'scanning' | 'unmeasurable' // when the agent has the server
  last?: string | null // YYYY-MM-DD; null with `counted` is Never ran
  note?: string // a counted null that may be too new for the logs
  reason?: string // why it is unmeasurable
  partial?: boolean // unmeasurable because some logs could not be read, so it may have run
  skipped?: string // why Claude Code does not load it
  offIn?: string[] // Claude Code, user and plugin servers: the project folders it is turned off in
  replacedIn?: string[] // Claude Code: projects where the project's own server is used instead (user: same name; plugin: same endpoint)
  copy?: McpCopy
  removable: boolean
  switchable: boolean // user and plugin servers per project, a local server in its project, Codex as a whole
}

export interface McpRule {
  rule: string
  verdict: 'allow' | 'ask' | 'deny'
  scope: 'global' | 'project' | 'local'
  dir: string | null
  whole: boolean // it covers every tool of the server
}

export interface McpServer {
  id: string
  name: string
  source: 'user' | 'plugin' | 'shared' | 'local' // shared: the project's .mcp.json; local: one project, only you
  plugin?: string
  project?: string // the folder, for shared and local
  cells: Record<McpAgent, McpCell>
  rules: McpRule[] // the Claude Code rules that name it
  runsWithoutAsking: { rule: string; dir: string | null }[] // the allow rules that no ask or deny rule beats
  differs: boolean // the two agents hold different definitions, also where only hidden parts differ
}

export interface McpRows {
  usage: 'scanning' | 'ready'
  rulesRead: boolean // false: a rule file could not be read, so more can run without asking than the rows say
  claudeRead: boolean // false: a file with that agent's servers could not be read whole
  codexRead: boolean
  agents: McpAgent[] // the ones on this Mac
  servers: McpServer[] // by name, then source
  projects: string[] // folders Claude Code knows that still exist: where a server can be turned off
  problems: string[]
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

// `activity.command`: the whole command of a failure's last run, line breaks and a leading cd included.
export interface ActivityCommand {
  command: string
  masked: boolean // a password in it was replaced by •••, so it is not what ran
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
  interrupted?: { path: string; files: number }[] // folders a move that was cut short left files in, for clean.putBack
}

// Files back in their place, sent on to the Trash because their place was taken again, and still in Winch's folder.
export interface CleanPutBackResult {
  files: number
  trashed: number
  left: number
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

export interface TokensProgress {
  id: number | string
  done: number // logs looked at, of `total`
  total: number
}

export interface TokensScanResult {
  logs: number
  read: number
  unreadable: number
  scannedAt: number
}
