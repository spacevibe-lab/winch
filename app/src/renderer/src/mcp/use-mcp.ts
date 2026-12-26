// `mcp.rows` for the MCP servers page. Read again each time the loadout's rows are: after every write, on window focus
// and after a scan.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { CoreFailure } from '@shared/methods'
import type { LoadoutRows, McpRows } from '@shared/wire'
import type { Loadout } from '../loadout'
import { idsOf, mcpWithout } from '../switched-off'

export function useMcp(loadout: Loadout) {
  const [state, setState] = useState<{ data: McpRows | null; error: string | null; after: LoadoutRows | null }>({ data: null, error: null, after: null })
  const latest = useRef(0)

  const read = useCallback(async (after: LoadoutRows | null) => {
    const turn = ++latest.current
    try {
      const data = await window.winch.call<McpRows>('mcp.rows')
      // An older answer that arrives late must not replace a newer one.
      if (turn === latest.current) setState({ data, error: null, after })
    } catch (error) {
      const message = (error as Partial<CoreFailure>)?.message ?? 'Winch could not reach its core.'
      if (turn === latest.current) setState((s) => ({ data: s.data, error: message, after }))
    }
  }, [])

  useEffect(() => {
    void read(loadout.rows)
  }, [loadout.rows, read])

  const { off, rows } = loadout
  const roots = rows?.roots
  const data = useMemo(() => state.data && mcpWithout(state.data, idsOf(off), roots ?? {}), [state.data, off, roots])

  return {
    data,
    error: state.error,
    stale: state.after !== loadout.rows, // the list is older than the last write or read: hold further writes
    reload: () => read(loadout.rows),
  }
}
