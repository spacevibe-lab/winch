import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { ChevronRight, Lock } from 'lucide-react'
import { cn } from 'cn'
import { AgentToggle } from '../equipment/AgentTile'
import { COLUMN, ROW, SortHeader } from '../equipment/ItemList'
import { holds, type Sort } from '../equipment/item-rows'
import { lastUsedWhy, rowLastUsed, rowLine, type McpRow, type McpSlot } from './mcp-rows'

export const lockLabel = (readOnly: 'plugin' | 'shared') => `${readOnly === 'plugin' ? 'Plugin' : 'Shared project'} server: no Copy or Remove`

export function McpList({ rows, projects, selected, sort, now, busy, short, onSort, onSelect, onToggle }: {
  rows: McpRow[]
  projects: string[]
  selected: string | null
  sort: Sort
  now: Date
  busy: boolean
  short: (text: string) => string
  onSort: (s: Sort) => void
  onSelect: (key: string | null) => void
  onToggle: (row: McpRow, slot: McpSlot) => void
}) {
  const listRef = useRef<HTMLUListElement>(null)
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
        <span className="min-w-0 flex-1">
          <SortHeader label="Server" by="name" sort={sort} onSort={onSort} />
        </span>
        <span className={COLUMN.used}>
          <SortHeader label="Last used" by="lastUsed" sort={sort} onSort={onSort} />
        </span>
        <span className="shrink-0" style={strip}>Agents</span>
        <span className={COLUMN.end} />
      </div>
      <ul
        ref={listRef}
        role="listbox"
        aria-label="MCP servers"
        tabIndex={0}
        aria-activedescendant={`row-${cursor}`}
        className="group/listbox flex flex-col rounded-b-xl outline-none"
        onKeyDown={onKeyDown}
      >
        {rows.map((row, i) => {
          const last = rowLastUsed(row, now)
          const line = rowLine(row, projects, short)
          return (
            <li
              key={row.key}
              id={`row-${i}`}
              role="option"
              aria-selected={i === at}
              data-name={row.name}
              data-source={row.server.source}
              className={cn(ROW, 'last:border-b-0', i === cursor && 'group-focus-visible/listbox:ring-2 group-focus-visible/listbox:ring-ring group-focus-visible/listbox:ring-inset')}
              // Opening the panel can move the list, so the second click of a double click may land on another row.
              onClick={(e) => e.detail < 2 && onSelect(row.key)}
            >
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="flex items-center gap-1.5">
                  <span className="truncate font-medium" title={row.name}>{row.name}</span>
                  {row.readOnly && <Lock className="size-3 shrink-0 text-muted-foreground" strokeWidth={1.75} role="img" aria-label={lockLabel(row.readOnly)} />}
                </span>
                <span className="truncate text-xs text-muted-foreground" title={line.map((p) => p.text).join(' · ')}>
                  {line.map((part, n) => (
                    <span key={n}>
                      {n > 0 && ' · '}
                      <span className={cn(part.warn && 'text-warn-text', part.mono && 'font-mono')}>{part.text}</span>
                    </span>
                  ))}
                </span>
              </span>
              <span className={cn(COLUMN.used, 'whitespace-nowrap text-muted-foreground')} title={lastUsedWhy(row.slots.filter(holds).map((s) => s.cell), last)}>
                {last.label}
              </span>
              <span className="flex shrink-0 items-center gap-1" style={strip}>
                {row.slots.map((slot) => (
                  <AgentToggle key={slot.agent.id} slot={slot} item={row.name} busy={busy} onToggle={(s) => onToggle(row, s)} />
                ))}
              </span>
              <ChevronRight className={cn(COLUMN.end, 'text-muted-foreground/70')} strokeWidth={1.75} aria-hidden />
            </li>
          )
        })}
      </ul>
    </div>
  )
}
