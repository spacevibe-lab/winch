import type { LoginItem } from './login-item'

// The core's method table (docs/internals/core-protocol.md, core/internal/rpc/methods.go `AllMethods`), minus
// `initialize`, which the main process owns. The preload bridge forwards only these names (EL-R2).
export const CORE_METHODS = [
  'clis.registry',
  'clis.setOn',
  'inventory.read',
  'usage.scan',
  'loadout.rows',
  'activity.read',
  'activity.subscribe',
  'activity.unsubscribe',
  'activity.stop',
  'activity.command',
  'loadout.copyToOther',
  'loadout.removeItem',
  'loadout.removeDeadHooks',
  'loadout.copyTo',
  'loadout.removeFrom',
  'loadout.removeMany',
  'journal.undo',
  'journal.history',
  'rules.snapshot',
  'rules.preview',
  'rules.setCapability',
  'rules.add',
  'rules.remove',
  'rules.changeVerdict',
  'rules.changeVerdicts',
  'rules.removeMany',
  'rules.check',
  'limits.read',
  'tokens.scan',
  'tokens.query',
  'findings.kept',
  'findings.keep',
  'findings.unkeep',
  'clean.scan',
  'clean.move',
  'clean.putBack',
  'mcp.rows',
  'mcp.copy',
  'mcp.remove',
  'mcp.setEnabled',
] as const

export type CoreMethod = (typeof CORE_METHODS)[number]

// Reads are sent again on a new core after a restart; every other method counts as a write and is never resent,
// because the dead core may have applied it.
export const READ_METHODS: ReadonlySet<string> = new Set([
  'clis.registry',
  'inventory.read',
  'usage.scan',
  'loadout.rows',
  'activity.read',
  'activity.command',
  'journal.history',
  'rules.snapshot',
  'rules.preview',
  'rules.check',
  'limits.read',
  'tokens.scan',
  'tokens.query',
  'findings.kept',
  'clean.scan',
  'mcp.rows',
])

// Notifications the core sends and the shell forwards to the renderer.
export const CORE_NOTIFICATIONS = ['usage/progress', 'tokens/progress', 'activity/report', 'clean/progress'] as const
export type CoreNotification = (typeof CORE_NOTIFICATIONS)[number]

export function isCoreMethod(name: unknown): name is CoreMethod {
  return typeof name === 'string' && (CORE_METHODS as readonly string[]).includes(name)
}

// The error a renderer call rejects with: the core's `{status, message}` when it gave one, else a fixed sentence.
export interface CoreFailure {
  code: number
  status?: number
  message: string
}

export interface CoreIdentity {
  protocolVersion: number
  core: { name: string; version: string }
  identity: { envPrefix: string; dataDir: string }
  methods: string[]
}

// `home` is the main process's own: the renderer needs it to write paths as `~/…`, and the core does not report it.
export interface AppIdentity extends CoreIdentity {
  home: string
}

// What the preload bridge exposes on `window.winch`.
export interface WinchBridge {
  call<T = unknown>(method: CoreMethod, params?: Record<string, unknown>): Promise<T>
  identity(): Promise<AppIdentity>
  loginItem(): Promise<LoginItem>
  setLoginItem(on: boolean): Promise<LoginItem>
  on(name: CoreNotification, listener: (params: unknown) => void): () => void
}
