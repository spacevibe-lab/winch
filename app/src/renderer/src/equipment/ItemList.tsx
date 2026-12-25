import { useEffect, useRef, type KeyboardEvent } from 'react'
import { ArrowDown, ArrowUp, ChevronRight, Trash2 } from 'lucide-react'
import { cn } from 'cn'
import { ACTIONS, AGENT, AgentCell, COLUMN, GROUP_TITLE, LastUsedCell, ReadOnlyLock, ROW, ROW_ACTIONS, RowAction } from './cells'
import { canRemove, lastUsed, sourceOf, type Group, type ItemRow, type Slot, type Sort } from './item-rows'
import { SourceIcon } from './SourceIcon'
import type { KindWords } from './kind-words'

export function SortHeader({ label, short, to, sort, onSort }: {
  label: string
  short?: string // what a narrow list has room for
  to: Sort // the first click's order
  sort: Sort
  onSort: (s: Sort) => void
}) {
  const on = sort.by === to.by && (sort.by !== 'sessions' || to.by !== 'sessions' || sort.agent === to.agent)
  const Arrow = sort.dir === 'asc' ? ArrowUp : ArrowDown
  return (
    <button
      type="button"
      aria-label={`Sort by ${label}${on ? (sort.dir === 'asc' ? ', ascending' : ', descending') : ''}`}
      className={cn('-my-1 inline-flex h-6 max-w-full min-w-6 items-center gap-1 rounded-sm outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring', on && 'text-foreground')}
      onClick={() => onSort(on ? { ...sort, dir: sort.dir === 'asc' ? 'desc' : 'asc' } : to)}
    >
      {short && <span className="truncate @[760px]/list:hidden">{short}</span>}
      <span className={cn('truncate', short && 'hidden @[760px]/list:inline')}>{label}</span>
      {on && <Arrow className="size-3 shrink-0" strokeWidth={1.75} aria-hidden />}
    </button>
  )
}

export function ItemList({ words, groups, sizes, selected, sort, now, busy, onSort, onSelect, onToggle, onRemove }: {
  words: KindWords
  groups: Group[]
  sizes: Map<Group['id'], number> // how many rows belong in each group now, also while one that left it keeps its place
  selected: string | null
  sort: Sort
  now: Date
  busy: boolean
  onSort: (s: Sort) => void
  onSelect: (key: string | null) => void
  onToggle: (row: ItemRow, slot: Slot) => void
  onRemove: (row: ItemRow) => void
}) {
  const listRef = useRef<HTMLDivElement>(null)
  const rows = groups.flatMap((g) => g.rows)
  const at = rows.findIndex((r) => r.key === selected)
  const agents = rows[0]?.slots.map((s) => s.agent) ?? []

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
      <div className="flex h-9 items-center gap-4 border-b px-3 text-xs text-muted-foreground">
        <span className="min-w-0 flex-1">
          <SortHeader label={words.column} to={{ by: 'name', dir: 'asc' }} sort={sort} onSort={onSort} />
        </span>
        {agents.map((a) => (
          <span key={a.id} className={AGENT}>
            <SortHeader label={`${a.name} sessions`} short={a.name.split(' ')[0]} to={{ by: 'sessions', agent: a.id, dir: 'desc' }} sort={sort} onSort={onSort} />
          </span>
        ))}
        <span className={COLUMN.used}>
          <SortHeader label="Last used" to={{ by: 'lastUsed', dir: 'desc' }} sort={sort} onSort={onSort} />
        </span>
        <span className={cn(ACTIONS, 'w-14')} />
      </div>
      <div
        ref={listRef}
        role="listbox"
        aria-label={`${words.column}s`}
        tabIndex={0}
        aria-activedescendant={at >= 0 ? `row-${at}` : undefined}
        className="group/listbox flex flex-col gap-6 rounded-xl pt-4 outline-none focus-visible:not-has-aria-selected:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        onKeyDown={onKeyDown}
      >
        {groups.map((group) => (
          <div key={group.title} role="group" aria-label={group.title}>
            <div className="flex items-baseline gap-2 px-3 pb-1.5" aria-hidden>
              <span className={GROUP_TITLE}>{group.title}</span>
              <span className="text-muted-foreground tabular-nums">{sizes.get(group.id) ?? 0}</span>
            </div>
            {group.rows.map((row) => {
              const i = rows.indexOf(row)
              const from = row.readOnly === 'plugin' ? words.plugin(row.owner) : row.project?.split('/').at(-1)
              const used = lastUsed(row, now)
              return (
                <div
                  key={row.key}
                  id={`row-${i}`}
                  role="option"
                  aria-selected={i === at}
                  data-name={row.name}
                  className={ROW}
                  // Opening the panel can move the list, so the second click of a double click may land on another row.
                  onClick={(e) => e.detail < 2 && onSelect(row.key)}
                >
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="flex items-center gap-1.5">
                      <span className="truncate font-medium" title={row.name}>{row.name}</span>
                      {row.readOnly && <ReadOnlyLock hint={words.readOnly(row.readOnly)} />}
                    </span>
                    <span className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
                      {from && <SourceIcon source={sourceOf(row)} className="size-3" />}
                      <span className="truncate" title={row.description}>{[from, row.description].filter(Boolean).join(' · ')}</span>
                    </span>
                  </span>
                  {row.slots.map((slot) => (
                    <AgentCell key={slot.agent.id} slot={slot} count={slot.cell.state === 'counted' ? slot.cell.sessions : null} item={row.name} busy={busy} onToggle={(s) => onToggle(row, s)} />
                  ))}
                  <LastUsedCell used={used} verb="used" now={now} />
                  <span className={cn(ACTIONS, 'w-14', ROW_ACTIONS)}>
                    {canRemove(row) && <RowAction label={`Remove ${row.name}…`} hint="Remove…" icon={<Trash2 />} busy={busy} onClick={() => onRemove(row)} />}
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
