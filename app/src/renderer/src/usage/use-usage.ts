// The token history: one scan for the whole app, and the answer the Usage page shows.
import { useCallback, useEffect, useRef, useState } from 'react'
import type { CoreFailure } from '@shared/methods'
import type { TokensProgress, TokensQueryResult, TokensScanResult } from '@shared/wire'

const SCAN_RUNNING = 409
const failureOf = (error: unknown) => error as Partial<CoreFailure>
const messageOf = (error: unknown) => failureOf(error)?.message ?? 'Winch could not reach its core.'

export interface TokenScan {
  scanning: boolean
  done: number // how many scans have finished; the page asks again when it moves
  progress: TokensProgress | null // of the scan that runs now, null until the core has said how far it is
  unreadable: number
  error: string | null
  run(): Promise<void>
}

// The agents delete their old logs, so the history is read after every log scan and not only when the page is open.
export function useTokenScan(logsScannedAt: number | null): TokenScan {
  const [state, setState] = useState({ scanning: false, done: 0, progress: null as TokensProgress | null, unreadable: 0, error: null as string | null })
  const running = useRef<Promise<void> | null>(null)
  const run = useCallback((): Promise<void> => {
    running.current ??= (async () => {
      setState((s) => ({ ...s, scanning: true, progress: null, error: null }))
      try {
        const { unreadable } = await scan()
        setState((s) => ({ ...s, unreadable, done: s.done + 1 }))
      } catch (error) {
        setState((s) => ({ ...s, error: messageOf(error) }))
      } finally {
        running.current = null
        setState((s) => ({ ...s, scanning: false }))
      }
    })()
    return running.current
  }, [])
  useEffect(() => window.winch.on('tokens/progress', (next) => setState((s) => ({ ...s, progress: next as TokensProgress }))), [])
  useEffect(() => {
    if (logsScannedAt !== null) void run()
  }, [logsScannedAt, run])
  return { ...state, run }
}

// The core runs one scan at a time and may still hold one a reloaded window asked for: wait for it. The other 409, a
// history that cannot be read, comes back at once and for good.
async function scan(): Promise<TokensScanResult> {
  for (;;) {
    try {
      return await window.winch.call<TokensScanResult>('tokens.scan')
    } catch (error) {
      const { status, message } = failureOf(error) ?? {}
      if (status !== SCAN_RUNNING || !message?.includes('already running')) throw error
      await new Promise((done) => setTimeout(done, 1000))
    }
  }
}

export interface Usage {
  result: TokensQueryResult | null
  error: string | null
  reload(): void
}

// `today` and `scans` are not sent: a new day or a finished scan asks again. `reload` asks for the period that is chosen
// when it runs, also from a handler of an earlier render. `off` holds the ids of the agents to leave out, joined by a space.
export function useUsage(days: number, today: string, scans: number, off: string): Usage {
  const [result, setResult] = useState<TokensQueryResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [asked, setAsked] = useState(0)
  const reload = useCallback(() => setAsked((n) => n + 1), [])
  const latest = useRef(0)
  const ask = useCallback(async () => {
    const turn = ++latest.current
    try {
      const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
      const answer = await window.winch.call<TokensQueryResult>('tokens.query', { days, timeZone, without: off ? off.split(' ') : [] })
      if (turn !== latest.current) return // an older answer must not replace a newer one
      setResult(answer)
      setError(null)
    } catch (failure) {
      if (turn === latest.current) setError(messageOf(failure))
    }
  }, [days, off])
  useEffect(() => {
    void ask()
    return () => void latest.current++
  }, [ask, today, scans, asked])
  return { result, error, reload }
}
