import { useEffect, useRef, type KeyboardEvent } from 'react'
import { ArrowDown, ArrowUp, Lock } from 'lucide-react'
import { cn } from 'cn'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { AgentToggle } from './AgentTile'
import { lastUsed, type ItemRow, type Slot, type SlotState, type Sort } from './item-rows'
import type { KindWords } from './kind-words'

export const COLUMN = { used: 'hidden w-24 shrink-0 @[520px]/list:block', end: 'w-3.5 shrink-0' }

// A row of a list in a card (Hooks and Rules), inside a `group/listbox`.
export const ROW =
  'relative flex h-14 items-center gap-3 border-b pr-3 pl-4 hover:bg-raised aria-selected:bg-raised aria-selected:before:absolute aria-selected:before:inset-y-2 aria-selected:before:left-0 aria-selected:before:w-0.5 aria-selected:before:rounded-full aria-selected:before:bg-primary group-focus-visible/listbox:aria-selected:ring-2 group-focus-visible/listbox:aria-selected:ring-ring group-focus-visible/listbox:aria-selected:ring-inset'

// A row of the list without a card (LB1): no lines between rows, and a frame around the selected one only.
const OPEN_ROW =
  'relative flex h-14 items-center gap-3 rounded-xl px-3 transition-colors duration-75 ring-inset hover:bg-card aria-selected:bg-card aria-selected:ring-1 aria-selected:ring-tile-line group-focus-visible/listbox:aria-selected:ring-2 group-focus-visible/listbox:aria-selected:ring-ring'

// Where the item comes from. A list too narrow for the column says it on the row's second line instead.
const WHERE = { column: 'hidden w-36 shrink-0 truncate @[760px]/list:block', inline: '@[760px]/list:hidden' }

const STATE_WORDS: Partial<Record<SlotState, string>> = { has: 'Has it', via: "Reads another agent's folder", missing: 'Missing' }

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

export function ItemList({ words, rows, selected, sort, now, busy, onSort, onSelect, onToggle }: {
  words: KindWords
  rows: ItemRow[]
  selected: string | null
  sort: Sort
  now: Date
  busy: boolean
  onSort: (s: Sort) => void
  onSelect: (key: string | null) => void
  onToggle: (row: ItemRow, slot: Slot) => void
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
    <div className="@container/list">
      <div className="flex h-9 items-center gap-3 border-b px-3 text-xs text-muted-foreground">
        <span className="min-w-0 flex-1">
          <SortHeader label={words.column} by="name" sort={sort} onSort={onSort} />
        </span>
        <span className={WHERE.column}>Where</span>
        <span className={COLUMN.used}>
          <SortHeader label="Last used" by="lastUsed" sort={sort} onSort={onSort} />
        </span>
        <span className="shrink-0 whitespace-nowrap" style={strip}>
          {words.agentsColumn.label}
        </span>
      </div>
      <ul
        ref={listRef}
        role="listbox"
        aria-label={`${words.column}s`}
        tabIndex={0}
        aria-activedescendant={at >= 0 ? `row-${at}` : undefined}
        className="group/listbox flex flex-col rounded-xl pt-1 outline-none focus-visible:not-has-aria-selected:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        onKeyDown={onKeyDown}
      >
        {rows.map((row, i) => {
          const where = row.readOnly === 'plugin' ? words.plugin(row.owner) : (row.project?.split('/').at(-1) ?? 'Global')
          return (
            <li
              key={row.key}
              id={`row-${i}`}
              role="option"
              aria-selected={i === at}
              data-name={row.name}
              className={OPEN_ROW}
              // Opening the panel can move the list, so the second click of a double click may land on another row.
              onClick={(e) => e.detail < 2 && onSelect(row.key)}
            >
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="flex items-center gap-1.5">
                  <span className="truncate font-medium">{row.name}</span>
                  {row.readOnly && (
                    <Tooltip>
                      <TooltipTrigger render={<span className="shrink-0" />}>
                        <Lock className="size-3 text-muted-foreground" strokeWidth={1.75} role="img" aria-label="Read-only" />
                      </TooltipTrigger>
                      <TooltipContent>{words.readOnly(row.readOnly)}</TooltipContent>
                    </Tooltip>
                  )}
                </span>
                <span className="truncate text-xs text-muted-foreground">
                  <span className={WHERE.inline}>
                    {where}
                    {row.description && ' · '}
                  </span>
                  {row.description}
                </span>
              </span>
              <span className={cn(WHERE.column, 'text-muted-foreground')} title={where}>{where}</span>
              <span className={cn(COLUMN.used, 'whitespace-nowrap text-muted-foreground')}>{lastUsed(row, now).label}</span>
              <span className="flex shrink-0 items-center gap-1" style={strip}>
                {row.slots.map((slot) => (
                  <AgentToggle key={slot.agent.id} slot={slot} item={row.name} busy={busy} state={STATE_WORDS[slot.state]} onToggle={(s) => onToggle(row, s)} />
                ))}
              </span>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
