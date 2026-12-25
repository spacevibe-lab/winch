import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { McpRow } from './mcp-rows'

// The rows as they stand on the page while the pointer is on them, as on Skills (`holdGroups`): a write or a scan changes
// what a row says but moves none, because the next click would write to another server than the one aimed at. Only `view`,
// what the person picked, moves them. `all` has every row as it is now; one that is gone leaves, a new one waits.
export function useHeldRows(rows: McpRow[], all: McpRow[], view: string) {
  const list = useRef<HTMLDivElement>(null)
  const [left, setLeft] = useState(0)
  // `:hover` also knows a list that opened or scrolled under a pointer that did not move; the browser's own event tells
  // when it left, because React's can stay out after a click replaced the icon under the pointer.
  const track = useCallback((el: HTMLDivElement) => {
    const onLeave = () => setLeft((n) => n + 1)
    list.current = el
    el.addEventListener('pointerleave', onLeave)
    return () => {
      list.current = null
      el.removeEventListener('pointerleave', onLeave)
    }
  }, [])
  const shown = useRef<{ view: string; keys: string[] } | null>(null)
  const held = useMemo(() => {
    if (shown.current?.view !== view || !list.current?.matches(':hover')) return rows
    const byKey = new Map(all.map((r) => [r.key, r]))
    const kept = shown.current.keys.flatMap((key) => byKey.get(key) ?? [])
    return kept.length > 0 ? kept : rows
    // `left` stands for the `:hover` read above
  }, [left, view, rows, all])
  useEffect(() => {
    shown.current = { view, keys: held.map((r) => r.key) }
  }, [view, held])
  return { rows: held, track }
}
