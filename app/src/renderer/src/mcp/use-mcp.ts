// `mcp.rows` for the MCP servers page. Read again each time the loadout's rows are: after every write, on window focus
// and after a scan.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { CoreFailure } from '@shared/methods'
import type { McpRows } from '@shared/wire'
import type { Loadout } from '../loadout'
import { idsOf, mcpWithout } from '../switched-off'

export function useMcp({ rows, busy, off }: Loadout) {
  const [state, setState] = useState<{ data: McpRows | null; error: string | null }>({ data: null, error: null })
  const [behind, setBehind] = useState(false)
  const latest = useRef(0)
  const writing = useRef(false)
  const read = useRef(false)

  const reload = useCallback(async () => {
    const turn = ++latest.current
    try {
      const data = await window.winch.call<McpRows>('mcp.rows')
      // An older answer that arrives late must not replace a newer one.
      if (turn !== latest.current) return
      setState({ data, error: null })
      read.current = true
    } catch (error) {
      if (turn !== latest.current) return
      const message = (error as Partial<CoreFailure>)?.message ?? 'Winch could not reach its core.'
      setState((s) => ({ data: s.data, error: message }))
    }
    if (!writing.current) setBehind(false) // a read that ends while a write runs is not the one after it
  }, [])

  // A read alone turns no button off, or the one with the focus would lose it each time the person comes back to the window.
  // The core refuses a removal, a copy or a switch that the files no longer fit, so an older list does no harm.
  useEffect(() => {
    writing.current = busy
    if (!busy) return void reload()
    if (!read.current) void reload() // opened during a write: a list to look at, with its controls off
    else latest.current++ // a read that began before the write must not pass for its result
    setBehind(true)
  }, [rows, busy, reload])

  const roots = rows?.roots
  const data = useMemo(() => state.data && mcpWithout(state.data, idsOf(off), roots ?? {}), [state.data, off, roots])

  return {
    data,
    error: state.error,
    busy: busy || behind, // a write runs, or its result is not on the page yet
    reload,
  }
}
