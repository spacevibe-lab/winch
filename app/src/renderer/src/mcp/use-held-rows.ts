import { useEffect, useMemo, useRef } from 'react'
import { useHands } from '../equipment/use-hands'

// For MCP servers and Hooks. The rows as they stand on the page while a hand is on them (`useHands`), as on Skills (`holdGroups`): a write or a scan
// changes what a row says but moves none, because the next click would write to another row than the one aimed at. Only
// `view`, what the person picked, moves them. `all` has every row as it is now; one that is gone leaves, a new one waits.
export function useHeldRows<R extends { key: string }>(rows: R[], all: R[], view: string) {
  const { track, left, holding } = useHands({ enterSelects: true })
  const shown = useRef<{ view: string; keys: string[] } | null>(null)
  const held = useMemo(() => {
    if (shown.current?.view !== view || !holding()) return rows
    const byKey = new Map(all.map((r) => [r.key, r]))
    const kept = shown.current.keys.flatMap((key) => byKey.get(key) ?? [])
    return kept.length > 0 ? kept : rows
    // `left` stands for what `holding` reads
  }, [left, holding, view, rows, all])
  useEffect(() => {
    shown.current = { view, keys: held.map((r) => r.key) }
  }, [view, held])
  return { rows: held, track }
}
