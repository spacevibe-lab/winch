import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { ChevronRight, Trash2 } from 'lucide-react'
import { cn } from 'cn'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { AgentTile, AgentToggle } from '../equipment/AgentTile'
import { ACTIONS, COLUMN, GROUP_TITLE, LastUsedCell, ReadOnlyLock, ROW, ROW_ACTIONS, RowAction } from '../equipment/cells'
import { SortHeader } from '../equipment/ItemList'
import type { Sort } from '../equipment/item-rows'
import { SourceIcon, SOURCES } from '../equipment/SourceIcon'
import { canRemoveServer, groupServers, rowLastUsed, rowLine, sourceOf, type McpRow, type McpSlot } from './mcp-rows'

export const lockLabel = (readOnly: 'plugin' | 'shared') => `${readOnly === 'plugin' ? 'Plugin' : 'Shared project'} server: no Add or Remove`

// What the logo means, for its hint. A logo with a look of its own says it in its reason already.
const stateText = ({ state, look, title }: McpSlot) =>
  state === 'has' ? (look ? null : title[0].toUpperCase() + title.slice(1)) : state === 'missing' ? 'Missing' : 'Not known'

export function McpList({ rows: sorted, projects, selected, sort, now, busy, short, onSort, onSelect, onToggle, onRemove }: {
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
  onRemove: (row: McpRow) => void
}) {
  const listRef = useRef<HTMLDivElement>(null)
  const groups = groupServers(sorted)
  const rows = groups.flatMap((g) => g.rows)
  const at = rows.findIndex((r) => r.key === selected)
  // Where the keyboard is: the selected row, else the one selected last, else the first.
  const [lastSelected, setLastSelected] = useState(selected)
  const cursor = at >= 0 ? at : Math.max(rows.findIndex((r) => r.key === lastSelected), 0)
  const strip = { width: Math.max((rows[0]?.slots.length ?? 0) * 32, 56) }

  useEffect(() => {
    if (selected) setLastSelected(selected)
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [selected])

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.target !== e.currentTarget && (e.key === 'Enter' || e.key === ' ')) return // they press the button in the row
    const to = { ArrowDown: Math.min(cursor + 1, rows.length - 1), ArrowUp: Math.max(cursor - 1, 0), Enter: cursor, ' ': cursor, Home: 0, End: rows.length - 1 }[e.key]
    if (e.key === 'Escape') onSelect(null)
    if (to === undefined) return
    e.preventDefault()
    onSelect(rows[to].key)
  }

  return (
    <div className="@container/list">
      <div className="flex h-9 items-center gap-4 border-b px-3 text-xs text-muted-foreground">
        <span className="min-w-0 flex-1">
          <SortHeader label="Server" to={{ by: 'name', dir: 'asc' }} sort={sort} onSort={onSort} />
        </span>
        <span className="shrink-0" style={strip}>Agents</span>
        <span className={COLUMN.used}>
          <SortHeader label="Last used" to={{ by: 'lastUsed', dir: 'desc' }} sort={sort} onSort={onSort} />
        </span>
        <span className={cn(ACTIONS, 'w-14')} />
      </div>
      <div
        ref={listRef}
        role="listbox"
        aria-label="MCP servers"
        tabIndex={0}
        aria-activedescendant={`row-${cursor}`}
        className="group/listbox flex flex-col gap-6 rounded-xl pt-4 outline-none"
        onKeyDown={onKeyDown}
      >
        {groups.map(({ source, rows: own }) => (
          <div key={source} role="group" aria-label={SOURCES[source].label}>
            <div className="flex items-baseline gap-2 px-3 pb-1.5" aria-hidden>
              <span className={GROUP_TITLE}>{SOURCES[source].label}</span>
              <span className="text-muted-foreground tabular-nums">{own.length}</span>
            </div>
            {own.map((row) => {
              const i = rows.indexOf(row)
              const line = rowLine(row, projects, short)
              return (
                <div
                  key={row.key}
                  id={`row-${i}`}
                  role="option"
                  aria-selected={i === at}
                  data-name={row.name}
                  data-source={row.server.source}
                  className={cn(ROW, i === cursor && 'group-focus-visible/listbox:ring-2 group-focus-visible/listbox:ring-ring')}
                  // Opening the panel can move the list, so the second click of a double click may land on another row.
                  onClick={(e) => e.detail < 2 && onSelect(row.key)}
                >
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="flex items-center gap-1.5">
                      <span className="truncate font-medium" title={row.name}>{row.name}</span>
                      {row.readOnly && <ReadOnlyLock hint={lockLabel(row.readOnly)} />}
                    </span>
                    <span className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
                      {source !== 'global' && <SourceIcon source={sourceOf(row)} className="size-3" />}
                      <span className="truncate" title={line.map((p) => p.text).join(' · ')}>
                        {line.map((part, n) => (
                          <span key={n}>
                            {n > 0 && ' · '}
                            <span className={cn(part.warn && 'text-warn-text', part.mono && 'font-mono')}>{part.text}</span>
                          </span>
                        ))}
                      </span>
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-2" style={strip}>
                    {row.slots.map((slot) =>
                      slot.state === 'notRead' ? (
                        <Tooltip key={slot.agent.id}>
                          <TooltipTrigger render={<span className="flex size-6" />}>
                            <AgentTile slot={slot} />
                          </TooltipTrigger>
                          <TooltipContent>{slot.title}</TooltipContent>
                        </Tooltip>
                      ) : (
                        <AgentToggle key={slot.agent.id} slot={slot} item={row.name} busy={busy} state={stateText(slot)} invites onToggle={(s) => onToggle(row, s)} />
                      ),
                    )}
                  </span>
                  <LastUsedCell used={rowLastUsed(row, now)} verb="used" now={now} />
                  <span className={cn(ACTIONS, 'w-14', ROW_ACTIONS)}>
                    {canRemoveServer(row) && <RowAction label={`Remove ${row.name}…`} hint="Remove…" icon={<Trash2 />} busy={busy} onClick={() => onRemove(row)} />}
                    <ChevronRight className="size-3.5" strokeWidth={1.75} aria-hidden />
                  </span>
                </div>
              )
            })}
          </div>
        ))}
      </div>
    </div>
  )
}
