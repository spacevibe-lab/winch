// The Activity report while its page is open: one full report from `activity.subscribe`, then a new full one whenever
// something changed. The core reads nothing once the page is left.
import { useCallback, useEffect, useRef, useState } from 'react'
import type { CoreFailure } from '@shared/methods'
import type { ActivityReport } from '@shared/wire'

// One request after the other: the core answers side by side, so an unsubscribe could overtake the subscribe before it and
// leave the core reading the logs with no page open.
let last: Promise<unknown> = Promise.resolve()
function inTurn<T>(request: () => Promise<T>): Promise<T> {
  const result = last.then(request)
  last = result.catch(() => {})
  return result
}

export interface ActivityState {
  report: ActivityReport | null
  error: string | null
  refresh(): Promise<void>
}

export function useActivity(): ActivityState {
  const [report, setReport] = useState<ActivityReport | null>(null)
  const [error, setError] = useState<string | null>(null)
  const open = useRef(false)

  const refresh = useCallback(async () => {
    if (!open.current) return
    try {
      const first = await inTurn(() => window.winch.call<ActivityReport>('activity.subscribe'))
      if (!open.current) return
      setReport(first)
      setError(null)
    } catch (failure) {
      if (open.current) setError((failure as Partial<CoreFailure>)?.message ?? 'Winch could not reach its core.')
    }
  }, [])

  useEffect(() => {
    open.current = true
    const off = window.winch.on('activity/report', (next) => {
      setReport(next as ActivityReport)
      setError(null)
    })
    void refresh()
    return () => {
      open.current = false
      off()
      inTurn(() => window.winch.call('activity.unsubscribe')).catch(() => {}) // a core that is gone polls nothing
    }
  }, [refresh])

  return { report, error, refresh }
}
