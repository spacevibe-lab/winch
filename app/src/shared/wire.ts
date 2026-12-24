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
