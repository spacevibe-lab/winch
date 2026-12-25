import { useCallback, useRef, useState } from 'react'

const MOVES = ['ArrowDown', 'ArrowUp', 'Home', 'End']

// Whether a person is on a list: the pointer is on it, or the arrow keys go through it. Until neither holds it no scan or
// write may move its rows, because the next click would land on another row than the one aimed at, and the next key would
// skip the rows that moved past the selected one. The keys hold it until the focus leaves, a click takes over or Escape.
// `track` is the ref of the element around the list, and `left` changes when a hand lets go, to draw the list anew.
// `enterSelects` says that Enter and Space select a row of this list too.
export function useHands({ enterSelects = false } = {}) {
  const list = useRef<HTMLDivElement>(null)
  const byKeys = useRef(false)
  const [left, setLeft] = useState(0)
  // `:hover` also knows a list that opened or scrolled under a pointer that did not move. The browser's own events tell when
  // it left: React's needs a `pointerout`, which never comes when a click replaced the icon under the pointer.
  const track = useCallback((el: HTMLDivElement) => {
    const onLeave = () => setLeft((n) => n + 1)
    const letGo = () => {
      if (!byKeys.current) return
      byKeys.current = false
      onLeave()
    }
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as Element
      if (!target.closest('[role="listbox"]')) return // a header's keys move no selection
      if (MOVES.includes(e.key) || (enterSelects && ['Enter', ' '].includes(e.key) && target.role === 'listbox')) byKeys.current = true
      else if (e.key === 'Escape') letGo()
    }
    list.current = el
    el.addEventListener('pointerleave', onLeave)
    el.addEventListener('keydown', onKey)
    el.addEventListener('focusout', letGo)
    el.addEventListener('pointerdown', letGo)
    return () => {
      list.current = null
      byKeys.current = false
      el.removeEventListener('pointerleave', onLeave)
      el.removeEventListener('keydown', onKey)
      el.removeEventListener('focusout', letGo)
      el.removeEventListener('pointerdown', letGo)
    }
  }, [enterSelects])
  const holding = useCallback(() => byKeys.current || (list.current?.matches(':hover') ?? false), [])
  return { track, left, holding }
}
