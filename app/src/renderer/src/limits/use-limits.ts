// One `limits.read` for the page: when it opens, when the window gets the focus, and every minute while it is open. The
// read is local files only.
import { useCallback, useEffect, useRef, useState } from 'react'
import type { CoreFailure } from '@shared/methods'
import type { LimitsEntry, LimitsResult, Registry, RegistryAgent } from '@shared/wire'
import { limitsWithout } from '../switched-off'

const EVERY_MS = 60_000

export interface Limits {
  entries: LimitsEntry[] | null
  registry: RegistryAgent[]
  error: string | null
  reload(): Promise<void>
}

// `off` holds the ids of the agents that are turned off: when it changes, the answer on the page is an old one.
export function useLimits(off: string): Limits {
  const [read, setRead] = useState<{ entries: LimitsEntry[] | null; registry: RegistryAgent[] }>({ entries: null, registry: [] })
  const [error, setError] = useState<string | null>(null)
  const latest = useRef(0)

  const reload = useCallback(async () => {
    const turn = ++latest.current
    try {
      const [{ clis, off }, { limits }] = await Promise.all([window.winch.call<Registry>('clis.registry'), window.winch.call<LimitsResult>('limits.read')])
      if (turn !== latest.current) return // an older answer must not replace a newer one
      setRead({ entries: limitsWithout(limits, off), registry: clis.filter((a) => !off.includes(a.id)) })
      setError(null)
    } catch (failure) {
      if (turn === latest.current) setError((failure as Partial<CoreFailure>)?.message ?? 'Winch could not reach its core.')
    }
  }, [])

  useEffect(() => {
    const run = () => void reload()
    run()
    const timer = setInterval(run, EVERY_MS)
    window.addEventListener('focus', run)
    return () => {
      latest.current++
      clearInterval(timer)
      window.removeEventListener('focus', run)
    }
  }, [reload, off])

  return { ...read, error, reload }
}
