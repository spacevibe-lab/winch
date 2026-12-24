import { useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, CalendarPlus, ChevronRight, Clock, Lock, Trash2 } from 'lucide-react'
import { cn } from 'cn'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { AgentToggle } from './AgentTile'
import { canRemove, holds, lastUsed, shortAge, sourceOf, type Group, type ItemRow, type LastUsed, type Slot, type SlotState, type Sort } from './item-rows'
import { SourceIcon } from './SourceIcon'
import type { KindWords } from './kind-words'

export const COLUMN = { used: 'hidden w-24 shrink-0 @[520px]/list:block', end: 'w-3.5 shrink-0' }

// A row of a list in a card (Hooks and Rules), inside a `group/listbox`.
export const ROW =
  'relative flex h-14 items-center gap-3 border-b pr-3 pl-4 hover:bg-raised aria-selected:bg-raised aria-selected:before:absolute aria-selected:before:inset-y-2 aria-selected:before:left-0 aria-selected:before:w-0.5 aria-selected:before:rounded-full aria-selected:before:bg-primary group-focus-visible/listbox:aria-selected:ring-2 group-focus-visible/listbox:aria-selected:ring-ring group-focus-visible/listbox:aria-selected:ring-inset'

// A row of the list without a card (LB1): no lines between rows, and a frame around the selected one only.
const OPEN_ROW =
  'group/row relative flex h-14 items-center gap-4 rounded-xl px-3 transition-colors duration-75 ring-inset hover:bg-card aria-selected:bg-card aria-selected:ring-1 aria-selected:ring-tile-line group-focus-visible/listbox:aria-selected:ring-2 group-focus-visible/listbox:aria-selected:ring-ring'

// One column per agent: its logo and right beside it its sessions, read as one (LB4).
const AGENT = 'w-16 shrink-0 @[760px]/list:w-36'
const ACTIONS = 'hidden w-14 shrink-0 @[760px]/list:flex'

const STATE_WORDS: Partial<Record<SlotState, string>> = { has: 'Has it', via: "Reads another agent's folder", missing: 'Missing', unknown: 'Not known' }

function SortHeader({ label, short, to, sort, onSort }: {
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
      className={cn('inline-flex max-w-full items-center gap-1 rounded-sm outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring', on && 'text-foreground')}
      onClick={() => onSort(on ? { ...sort, dir: sort.dir === 'asc' ? 'desc' : 'asc' } : to)}
    >
      {short && <span className="truncate @[760px]/list:hidden">{short}</span>}
      <span className={cn('truncate', short && 'hidden @[760px]/list:inline')}>{label}</span>
      {on && <Arrow className="size-3 shrink-0" strokeWidth={1.75} aria-hidden />}
    </button>
  )
}

const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 })

function Short({ icon, hint, muted = false, children }: { icon?: ReactNode; hint: string; muted?: boolean; children: string }) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <span
            className={cn('flex h-5 w-fit items-center gap-1.5 whitespace-nowrap [&_svg]:size-3.5 [&_svg]:stroke-[1.75] [&_svg:not([class*=text-])]:text-muted-foreground', muted && 'text-muted-foreground')}
          />
        }
      >
        {icon && <span aria-hidden>{icon}</span>}
        <span aria-hidden>{children}</span>
        <span className="sr-only">{hint}</span>
      </TooltipTrigger>
      <TooltipContent>{hint}</TooltipContent>
    </Tooltip>
  )
}

function AgentCell({ slot, item, busy, onToggle }: { slot: Slot; item: string; busy: boolean; onToggle: (slot: Slot) => void }) {
  const { cell } = slot
  return (
    <span className={cn(AGENT, 'flex items-center gap-2')}>
      <AgentToggle slot={slot} item={item} busy={busy} state={STATE_WORDS[slot.state]} invites onToggle={onToggle} />
      {holds(slot) && cell.state === 'counted' && (
        <span className={cn('tabular-nums', cell.sessions === 0 && 'text-muted-foreground')}>{compact.format(cell.sessions)}</span>
      )}
      {holds(slot) && cell.state !== 'counted' && (
        <Short hint={cell.state === 'scanning' ? 'Scanning the session logs' : `Unmeasurable${cell.state === 'unmeasurable' ? `: ${cell.reason}` : ''}`} muted>
          {cell.state === 'scanning' ? '…' : 'n/a'}
        </Short>
      )}
    </span>
  )
}

// Said as short as a figure, so that every row keeps the same rhythm (LB4). Each has its words in a hint.
function LastUsedCell({ used, now }: { used: LastUsed; now: Date }) {
  const say = {
    ran: used.day
      ? { icon: <Clock />, text: shortAge(used.day, now), hint: `Last used ${used.label.toLowerCase()}` }
      : { icon: <Clock />, text: 'Ran', hint: 'It ran, but the logs do not say when' },
    neverRan: { icon: <Clock className="text-warn" />, text: 'Never', hint: 'Never ran' },
    addedRecently: { icon: <CalendarPlus />, text: 'New', hint: 'Added recently, so it may not have had time to run' },
    unmeasurable: { icon: <Clock />, text: 'n/a', hint: 'Unmeasurable' },
    scanning: { icon: <Clock />, text: '…', hint: 'Scanning the session logs' },
  }[used.state]
  return (
    <span className={COLUMN.used}>
      <Short icon={say.icon} hint={say.hint} muted={used.state !== 'ran'}>{say.text}</Short>
    </span>
  )
}

export function ItemList({ words, groups, selected, sort, now, busy, onSort, onSelect, onToggle, onRemove }: {
  words: KindWords
  groups: Group[]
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
        <span className={ACTIONS} />
      </div>
      <div
        ref={listRef}
        role="listbox"
        aria-label={`${words.column}s`}
        tabIndex={0}
        aria-activedescendant={at >= 0 ? `row-${at}` : undefined}
        className="group/listbox flex flex-col gap-4 rounded-xl pt-3 outline-none focus-visible:not-has-aria-selected:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        onKeyDown={onKeyDown}
      >
        {groups.map((group) => (
          <div key={group.title} role="group" aria-label={group.title}>
            <div className="px-3 pb-1 font-medium" aria-hidden>{group.title}</div>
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
                    <span className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
                      {from && <SourceIcon source={sourceOf(row)} className="size-3" />}
                      <span className="truncate">{[from, row.description].filter(Boolean).join(' · ')}</span>
                    </span>
                  </span>
                  {row.slots.map((slot) => (
                    <AgentCell key={slot.agent.id} slot={slot} item={row.name} busy={busy} onToggle={(s) => onToggle(row, s)} />
                  ))}
                  <LastUsedCell used={used} now={now} />
                  <span className={cn(ACTIONS, 'invisible items-center justify-end gap-1 text-muted-foreground group-hover/row:visible')}>
                    {canRemove(row) && (
                      <Tooltip>
                        <TooltipTrigger
                          render={
                            <Button
                              variant="ghost"
                              size="icon"
                              tabIndex={-1} // the detail panel is the keyboard path, as for the logos
                              disabled={busy}
                              aria-label={`Remove ${row.name}…`}
                              onClick={(e) => {
                                e.stopPropagation()
                                if (e.detail < 2) onRemove(row)
                              }}
                            />
                          }
                        >
                          <Trash2 className="size-3.5" strokeWidth={1.75} />
                        </TooltipTrigger>
                        <TooltipContent>Remove…</TooltipContent>
                      </Tooltip>
                    )}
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
