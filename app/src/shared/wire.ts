// The part of the core's wire types (docs/internals/core-protocol.md, "Wire types") the renderer reads.
export type ItemKind = 'skill' | 'agent'

export interface RegistryAgent {
  id: string
  name: string
  supports: { skill: boolean; agent: boolean; hook: boolean; rule: boolean; logs: boolean; limits: boolean }
}

// A skill's or subagent's cell: `counted` carries sessions. Hooks count runs and get their own type with their page.
export type ItemCell =
  | { state: 'counted'; sessions: number; days: string[]; last: string | null; note?: string }
  | { state: 'unmeasurable'; reason: string }
  | { state: 'scanning' | 'missing' | 'unknown' | 'notSupported' }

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
  extraItems: InventoryItem[]
  problems: string[]
  extraProblems: string[]
  folders: Folder[]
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
