import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { cn } from 'cn'
import { GROUP_TITLE, ROW } from '../equipment/cells'

export interface ListGroup<R> {
  title: string
  note?: string
  rows: R[]
}

// The list both views of the Activity page share: groups of rows in one listbox, as on the Hooks page.
export function GroupedList<R extends { key: string }>({ label, head, groups, selected, onSelect, children }: {
  label: string
  head: ReactNode
  groups: ListGroup<R>[]
  selected: string | null
  onSelect: (key: string | null) => void
  children: (row: R) => ReactNode
}) {
  const box = useRef<HTMLDivElement>(null)
  const rows = groups.flatMap((g) => g.rows)
  const at = rows.findIndex((r) => r.key === selected)
  // With nothing selected the row that was selected last holds the keyboard's place, else the first.
  const [last, setLast] = useState<string | null>(null)
  if (at >= 0 && last !== selected) setLast(selected)
  const cursor = Math.max(at >= 0 ? at : rows.findIndex((r) => r.key === last), 0)

  useEffect(() => {
    box.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [selected])

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') return onSelect(null)
    const to = { ArrowDown: at < 0 ? cursor : Math.min(at + 1, rows.length - 1), ArrowUp: at < 0 ? cursor : Math.max(at - 1, 0), Enter: cursor, ' ': cursor, Home: 0, End: rows.length - 1 }[e.key]
    if (to === undefined) return
    e.preventDefault()
    onSelect(rows[to].key)
  }

  return (
    <div className="@container/list">
      <div className="flex h-9 items-center gap-4 border-b px-3 text-xs text-muted-foreground">{head}</div>
      <div
        ref={box}
        role="listbox"
        aria-label={label}
        tabIndex={0}
        aria-activedescendant={`row-${cursor}`}
        className="group/listbox flex flex-col gap-6 rounded-xl pt-4 outline-none"
        onKeyDown={onKeyDown}
      >
        {groups.map((group) => (
          <div key={group.title} role="group" aria-label={group.title}>
            <div className="flex items-baseline gap-2 px-3 pb-1.5" aria-hidden>
              <span className={GROUP_TITLE}>{group.title}</span>
              <span className="text-muted-foreground tabular-nums">{group.rows.length}</span>
              {group.note && <span className="truncate text-xs text-muted-foreground">{group.note}</span>}
            </div>
            {group.rows.map((row) => {
              const i = rows.indexOf(row)
              return (
                <div
                  key={row.key}
                  id={`row-${i}`}
                  role="option"
                  aria-selected={i === at}
                  data-key={row.key}
                  className={cn(ROW, i === cursor && 'group-focus-visible/listbox:ring-2 group-focus-visible/listbox:ring-ring')}
                  // Opening the panel can move the list, so the second click of a double click may land on another row.
                  onClick={(e) => e.detail < 2 && onSelect(row.key)}
                >
                  {children(row)}
                </div>
              )
            })}
          </div>
        ))}
      </div>
    </div>
  )
}
