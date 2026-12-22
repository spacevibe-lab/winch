// Owns the core child for the whole app: lazy start, handshake, restarts with backoff, the read/write resend rule,
// cancellation, and the one Activity subscription shared by every window. Electron-free (EL-R2).
import { EventEmitter } from 'node:events'
import { CoreSession, RESTARTED } from './session'
import { READ_METHODS, type CoreFailure, type CoreIdentity } from '../../shared/methods'

export const PROTOCOL_VERSION = 1
const HANDSHAKE_MS = 10_000
const MAX_BACKOFF_MS = 5_000

export const CANCELLED: CoreFailure = { code: -32800, message: 'Cancelled.' }

// A request no live core ever took, or a read that got no answer twice. Unlike RESTARTED, this request changed nothing;
// the message does not say so, because an earlier write may have.
export const NO_ANSWER: CoreFailure = { code: -32000, status: 500, message: 'Winch could not start its core. Try again.' }

export interface ConnectionOptions {
  binary: string
  env: NodeJS.ProcessEnv
  client: { name: string; version: string }
}

export class CoreConnection extends EventEmitter {
  private session: CoreSession | null = null
  private starting: Promise<CoreSession> | null = null
  private identity: CoreIdentity | null = null
  private startupProblem: CoreFailure | null = null
  private failures = 0
  private nextId = 1
  private activityParams: Record<string, unknown> | null = null
  private closed = false

  constructor(private readonly options: ConnectionOptions) {
    super()
  }

  async coreIdentity(): Promise<CoreIdentity> {
    await this.reach()
    return this.identity as CoreIdentity
  }

  // Sends one request. A read in flight when the core dies is sent once more on a new core; a write is never sent
  // again and fails with RESTARTED. A request that never reached a live pipe is sent whatever it is.
  async call(method: string, params?: Record<string, unknown>, signal?: AbortSignal): Promise<unknown> {
    const isRead = READ_METHODS.has(method)
    let resent = false
    for (;;) {
      if (signal?.aborted) throw CANCELLED
      const session = await this.reach()
      if (session.isDead) continue
      const id = this.nextId++
      const reply = session.request(id, method, params)
      try {
        const result = await this.withCancel(reply, session, id, isRead, signal)
        this.failures = 0
        this.track(method, params)
        return result
      } catch (failure) {
        if (failure === RESTARTED && isRead && !resent) {
          resent = true
          continue
        }
        if (failure === RESTARTED && isRead) throw NO_ANSWER
        throw failure
      }
    }
  }

  close(): void {
    this.closed = true
    this.session?.close()
  }

  // A cancelled read answers at once and ignores the late reply. A cancelled write sends $/cancelRequest and keeps
  // waiting, because once the core is inside the write lock the real result and its Undo entry must not be hidden.
  private withCancel(reply: Promise<unknown>, session: CoreSession, id: number, isRead: boolean, signal?: AbortSignal): Promise<unknown> {
    if (!signal) return reply
    return new Promise((resolve, reject) => {
      const onAbort = () => {
        session.cancel(id)
        if (isRead) reject(CANCELLED)
      }
      signal.addEventListener('abort', onAbort, { once: true })
      reply.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort))
    })
  }

  // Remembers the Activity subscription, so a restarted core gets it back and every window keeps getting reports.
  private track(method: string, params?: Record<string, unknown>): void {
    if (method === 'activity.subscribe') this.activityParams = params ?? {}
    if (method === 'activity.unsubscribe') this.activityParams = null
  }

  private async reach(): Promise<CoreSession> {
    try {
      return await this.liveSession()
    } catch (failure) {
      throw failure === RESTARTED ? NO_ANSWER : failure
    }
  }

  private async liveSession(): Promise<CoreSession> {
    if (this.closed) throw RESTARTED
    if (this.startupProblem) throw this.startupProblem
    if (this.session && !this.session.isDead) return this.session
    if (!this.starting) {
      this.starting = this.start().finally(() => {
        this.starting = null
      })
    }
    return this.starting
  }

  private async start(): Promise<CoreSession> {
    if (this.failures > 0) {
      const delay = Math.min(250 * 2 ** (this.failures - 1), MAX_BACKOFF_MS)
      await new Promise((r) => setTimeout(r, delay))
    }
    this.failures += 1
    const session = new CoreSession(
      this.options.binary,
      this.options.env,
      (method, params) => this.emit('notification', method, params),
      (dead) => {
        if (this.session === dead) this.session = null
        if (!this.closed && this.activityParams) void this.resubscribe()
      },
    )
    let timer: NodeJS.Timeout | undefined
    try {
      const handshake = session.request(this.nextId++, 'initialize', {
        protocolVersion: PROTOCOL_VERSION,
        client: this.options.client,
      })
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(RESTARTED), HANDSHAKE_MS)
      })
      this.identity = (await Promise.race([handshake, timeout])) as CoreIdentity
    } catch (failure) {
      session.kill()
      const f = failure as CoreFailure
      // A protocol-version mismatch is a stored startup problem, never a restart loop.
      if (f.code === -32001) {
        this.startupProblem = { code: f.code, message: 'This Winch engine speaks another protocol version. Reinstall Winch.' }
        throw this.startupProblem
      }
      throw f
    } finally {
      clearTimeout(timer)
    }
    this.session = session
    return session
  }

  private async resubscribe(): Promise<void> {
    try {
      const report = await this.call('activity.subscribe', this.activityParams ?? {})
      this.emit('notification', 'activity/report', report)
    } catch {
      // The next request or subscribe starts the core again.
    }
  }
}
