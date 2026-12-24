import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { ChevronRight, Lock } from 'lucide-react'
import { cn } from 'cn'
import { AgentToggle } from '../equipment/AgentTile'
import { COLUMN, ROW } from '../equipment/ItemList'
import { eventText, lastRun, weekErrors, type HookRow, type HookSlot } from './hook-rows'

export const errorText = (n: number) => `${n} ${n === 1 ? 'error' : 'errors'}`

export function originText(row: HookRow): string {
  if (row.readOnly === 'plugin') return `${row.owner} plugin`
  if (row.readOnly === 'config') return `Global · ${row.file.split('/').at(-1)}`
  return row.project ? `${row.project.split('/').at(-1)} · ${row.file.split('/').at(-1)}` : 'Global'
}

export function HookList({ rows, selected, now, busy, onSelect, onToggle }: {
  rows: HookRow[] // in event order
  selected: string | null
  now: Date
  busy: boolean
  onSelect: (key: string | null) => void
  onToggle: (row: HookRow, slot: HookSlot) => void
}) {
  const listRef = useRef<HTMLDivElement>(null)
  const at = rows.findIndex((r) => r.key === selected)
  // Where the keyboard is: the selected row, else the one selected last, else the first.
  const [lastSelected, setLastSelected] = useState(selected)
  const cursor = at >= 0 ? at : Math.max(rows.findIndex((r) => r.key === lastSelected), 0)
  const strip = { width: Math.max((rows[0]?.slots.length ?? 0) * 28, 56) }

  useEffect(() => {
    if (selected) setLastSelected(selected)
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [selected])

  const onKeyDown = (e: KeyboardEvent) => {
    const to = { ArrowDown: Math.min(cursor + 1, rows.length - 1), ArrowUp: Math.max(cursor - 1, 0), Enter: cursor, ' ': cursor, Home: 0, End: rows.length - 1 }[e.key]
    if (e.key === 'Escape') onSelect(null)
    if (to === undefined) return
    e.preventDefault()
    onSelect(rows[to].key)
  }

  return (
    <div className="@container/list overflow-hidden rounded-xl border bg-card">
      <div className="flex h-9 items-center gap-3 border-b pr-3 pl-4 text-xs text-muted-foreground">
        <span className="min-w-0 flex-1 text-foreground">Hook, by event</span>
        <span className={COLUMN.used}>Last run</span>
        <span className="shrink-0" style={strip}>Agents</span>
        <span className={COLUMN.end} />
      </div>
      <div
        ref={listRef}
        role="listbox"
        aria-label="Hooks"
        tabIndex={0}
        aria-activedescendant={`row-${cursor}`}
        className="group/listbox flex flex-col rounded-b-xl outline-none"
        onKeyDown={onKeyDown}
      >
        {[...Map.groupBy(rows, (r) => r.event)].map(([event, own]) => (
          <div key={event} role="group" aria-labelledby={`event-${event}`} className="group/event">
            <div id={`event-${event}`} className="flex h-8 items-center gap-2 border-b bg-accent/50 pr-3 pl-4 text-xs text-muted-foreground">
              <span className="font-mono text-foreground">{event}</span>
              <span className="truncate">{eventText(event)}</span>
              <span className="ml-auto tabular-nums">{own.length}</span>
            </div>
            {own.map((row) => {
              const i = rows.indexOf(row)
              const errors = weekErrors(row)
              return (
                <div
                  key={row.key}
                  id={`row-${i}`}
                  role="option"
                  aria-selected={i === at}
                  data-name={row.name}
                  className={cn(ROW, 'group-last/event:last:border-b-0', i === cursor && 'group-focus-visible/listbox:ring-2 group-focus-visible/listbox:ring-ring group-focus-visible/listbox:ring-inset')}
                  // Opening the panel can move the list, so the second click of a double click may land on another row.
                  onClick={(e) => e.detail < 2 && onSelect(row.key)}
                >
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="flex items-center gap-2">
                      <span className="truncate font-mono text-xs" title={row.name}>{row.name}</span>
                      {row.matcher && (
                        <span className="flex h-5 max-w-1/2 shrink-0 items-center rounded-sm border border-input px-1.5 font-mono text-2xs text-muted-foreground" title={`Matcher: ${row.matcher}`}>
                          <span className="truncate">{row.matcher}</span>
                        </span>
                      )}
                      {row.readOnly && <Lock className="size-3 shrink-0 text-muted-foreground" strokeWidth={1.75} role="img" aria-label="Read-only" />}
                    </span>
                    <span className="truncate text-xs text-muted-foreground">
                      {originText(row)}
                      {errors > 0 && <> · <span className="text-warn-text">{errorText(errors)} in 7 days</span></>}
                      {row.missingScripts.length > 0 && <> · <span className="text-warn-text">script missing</span></>}
                    </span>
                  </span>
                  <span className={cn(COLUMN.used, 'whitespace-nowrap text-muted-foreground')}>{lastRun(row, now).label}</span>
                  <span className="flex shrink-0 items-center gap-1" style={strip}>
                    {row.slots.map((slot) => (
                      <AgentToggle key={slot.agent.id} slot={slot} item={row.name} busy={busy} onToggle={(s) => onToggle(row, s)} />
                    ))}
                  </span>
                  <ChevronRight className={cn(COLUMN.end, 'text-muted-foreground/70')} strokeWidth={1.75} aria-hidden />
                </div>
              )
            })}
          </div>
        ))}
      </div>
    </div>
  )
}
