import { useEffect, useRef, type KeyboardEvent } from 'react'
import { ArrowDown, ArrowUp, ChevronRight, Lock, Plus } from 'lucide-react'
import { cn } from 'cn'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { AgentTile } from './AgentTile'
import { lastUsed, type ItemRow, type Slot, type Sort } from './item-rows'
import type { KindWords } from './kind-words'

const list = new Intl.ListFormat('en', { type: 'conjunction' })
const COLUMN = { used: 'hidden w-24 shrink-0 @[520px]/list:block', end: 'w-3.5 shrink-0' }

function SortHeader({ label, by, sort, onSort }: { label: string; by: Sort['by']; sort: Sort; onSort: (s: Sort) => void }) {
  const on = sort.by === by
  const Arrow = sort.dir === 'asc' ? ArrowUp : ArrowDown
  const next: Sort = on ? { by, dir: sort.dir === 'asc' ? 'desc' : 'asc' } : { by, dir: by === 'name' ? 'asc' : 'desc' }
  return (
    <button
      type="button"
      aria-label={`Sort by ${label}${on ? (sort.dir === 'asc' ? ', ascending' : ', descending') : ''}`}
      className={cn('inline-flex items-center gap-1 rounded-sm outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring', on && 'text-foreground')}
      onClick={() => onSort(next)}
    >
      {label}
      {on && <Arrow className="size-3" strokeWidth={1.75} aria-hidden />}
    </button>
  )
}

// A missing tile that can take a copy turns into "+" under the pointer. The keyboard path is Copy in the detail panel.
function CopyTile({ row, slot, busy, onCopy }: { row: ItemRow; slot: Slot; busy: boolean; onCopy: () => void }) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            tabIndex={-1}
            disabled={busy}
            aria-label={`Copy ${row.name} to ${slot.agent.name}`}
            className="group/copy relative size-6"
            onClick={(e) => {
              e.stopPropagation()
              onCopy()
            }}
          />
        }
      >
        <AgentTile slot={slot} className="group-hover/copy:hidden" />
        <span className="hidden size-6 place-items-center rounded-md bg-tile-hover text-foreground group-hover/copy:grid">
          <Plus className="size-3.5" strokeWidth={1.75} aria-hidden />
        </span>
      </TooltipTrigger>
      <TooltipContent>
        <span>
          Copy to {slot.agent.name}
          {slot.alsoReads.length > 0 && (
            <span className="text-muted-foreground">
              {' '}
              · {list.format(slot.alsoReads)} {slot.alsoReads.length === 1 ? 'reads' : 'read'} it too
            </span>
          )}
          {slot.copyDrops && <span className="text-muted-foreground"> · some fields are dropped</span>}
        </span>
      </TooltipContent>
    </Tooltip>
  )
}

export function ItemList({ words, rows, selected, sort, now, busy, onSort, onSelect, onCopy }: {
  words: KindWords
  rows: ItemRow[]
  selected: string | null
  sort: Sort
  now: Date
  busy: boolean
  onSort: (s: Sort) => void
  onSelect: (key: string | null) => void
  onCopy: (row: ItemRow, agentId: string) => void
}) {
  const listRef = useRef<HTMLUListElement>(null)
  const at = rows.findIndex((r) => r.key === selected)
  const strip = { width: Math.max((rows[0]?.slots.length ?? 0) * 28, words.agentsColumn.minWidth) }

  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [selected])

  const onKeyDown = (e: KeyboardEvent) => {
    const to = { ArrowDown: Math.min(at + 1, rows.length - 1), ArrowUp: Math.max(at - 1, 0), Home: 0, End: rows.length - 1 }[e.key]
    if (e.key === 'Escape') onSelect(null)
    if (to === undefined) return
    e.preventDefault()
    onSelect(rows[to].key)
  }

  return (
    <div className="@container/list overflow-hidden rounded-xl border bg-card">
      <div className="flex h-9 items-center gap-3 border-b pr-3 pl-4 text-xs text-muted-foreground">
        <span className="min-w-0 flex-1">
          <SortHeader label={words.column} by="name" sort={sort} onSort={onSort} />
        </span>
        <span className={COLUMN.used}>
          <SortHeader label="Last used" by="lastUsed" sort={sort} onSort={onSort} />
        </span>
        <span className="shrink-0 whitespace-nowrap" style={strip}>
          {words.agentsColumn.label}
        </span>
        <span className={COLUMN.end} />
      </div>
      <ul
        ref={listRef}
        role="listbox"
        aria-label={`${words.column}s`}
        tabIndex={0}
        aria-activedescendant={at >= 0 ? `row-${at}` : undefined}
        className="group/listbox flex flex-col rounded-b-xl outline-none focus-visible:not-has-aria-selected:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        onKeyDown={onKeyDown}
      >
        {rows.map((row, i) => (
          <li
            key={row.key}
            id={`row-${i}`}
            role="option"
            aria-selected={i === at}
            data-name={row.name}
            className="relative flex h-14 items-center gap-3 border-b pr-3 pl-4 last:border-b-0 hover:bg-raised aria-selected:bg-raised aria-selected:before:absolute aria-selected:before:inset-y-2 aria-selected:before:left-0 aria-selected:before:w-0.5 aria-selected:before:rounded-full aria-selected:before:bg-primary group-focus-visible/listbox:aria-selected:ring-2 group-focus-visible/listbox:aria-selected:ring-ring group-focus-visible/listbox:aria-selected:ring-inset"
            // Opening the panel can move the list, so the second click of a double click may land on another row.
            onClick={(e) => e.detail < 2 && onSelect(row.key)}
          >
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="flex items-center gap-1.5">
                <span className="truncate font-medium">{row.name}</span>
                {row.readOnly && <Lock className="size-3 shrink-0 text-muted-foreground" strokeWidth={1.75} role="img" aria-label="Read-only" />}
              </span>
              <span className="truncate text-xs text-muted-foreground">
                {[row.readOnly === 'plugin' ? words.plugin(row.owner) : (row.project?.split('/').at(-1) ?? 'Global'), row.description].filter(Boolean).join(' · ')}
              </span>
            </span>
            <span className={cn(COLUMN.used, 'whitespace-nowrap text-muted-foreground')}>{lastUsed(row, now).label}</span>
            <span className="flex shrink-0 items-center gap-1" style={strip}>
              {row.slots.map((slot) =>
                slot.copyTo ? (
                  <CopyTile key={slot.agent.id} row={row} slot={slot} busy={busy} onCopy={() => onCopy(row, slot.agent.id)} />
                ) : (
                  <AgentTile key={slot.agent.id} slot={slot} />
                ),
              )}
            </span>
            <ChevronRight className={cn(COLUMN.end, 'text-muted-foreground/70')} strokeWidth={1.75} aria-hidden />
          </li>
        ))}
      </ul>
    </div>
  )
}
