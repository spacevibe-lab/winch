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
