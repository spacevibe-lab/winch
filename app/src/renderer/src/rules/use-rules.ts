// Every settings file with Claude Code rules, one `rules.snapshot` each: the core reads one file per call.
import { useCallback, useEffect, useRef, useState } from 'react'
import type { CoreFailure } from '@shared/methods'
import type { RulesSnapshot } from '@shared/wire'
import { coreText } from '../core-text'
import type { Loadout } from '../loadout'

const NOT_FOUND = 404

type Read = (scope: string, dir: string | null) => Promise<RulesSnapshot>
const ask: Read = (scope, dir) => window.winch.call<RulesSnapshot>('rules.snapshot', { scope, dir })

export async function readAll(read: Read = ask): Promise<RulesSnapshot[]> {
  const global = await read('global', null)
  const own = await Promise.all(
    global.projectDirs.flatMap((dir) =>
      ['project', 'local'].map(async (scope) => {
        try {
          const snapshot = await read(scope, dir)
          return snapshot.scope === scope ? [snapshot] : [] // the project left the list meanwhile
        } catch (error) {
          if ((error as Partial<CoreFailure>)?.status === NOT_FOUND) return [] // its folder was deleted
          throw error
        }
      }),
    ),
  )
  return [global, ...own.flat()]
}

export interface Rules {
  snapshots: RulesSnapshot[] | null
  error: string | null
  busy: boolean // a write runs, or its result is not on the page yet
  reload(): Promise<void>
}

export function useRules({ rows, busy }: Loadout): Rules {
  const [snapshots, setSnapshots] = useState<RulesSnapshot[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [behind, setBehind] = useState(false)
  const latest = useRef(0)

  const reload = useCallback(async () => {
    const turn = ++latest.current
    try {
      const next = await readAll()
      if (turn !== latest.current) return
      setSnapshots(next)
      setError(null)
    } catch (failure) {
      if (turn !== latest.current) return
      setError(coreText((failure as Partial<CoreFailure>)?.message ?? 'Winch could not reach its core.'))
    }
    setBehind(false)
  }, [])

  // `rows` is new after every read of the equipment: when the window gets the focus, and after each write and Undo. That
  // read also refreshes the core's project list.
  useEffect(() => {
    if (!busy) return void reload()
    latest.current++ // a read that began before the write must not pass for its result
    setBehind(true)
  }, [rows, busy, reload])

  return { snapshots, error, busy: busy || behind, reload }
}
