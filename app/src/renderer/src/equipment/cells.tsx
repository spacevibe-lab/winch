// The parts of a row that every equipment list shares: the row itself, its columns and what stands in them (LB1, LB4).
import type { ReactNode } from 'react'
import { CalendarPlus, Clock, Lock } from 'lucide-react'
import { cn } from 'cn'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import type { HookCell, ItemCell } from '@shared/wire'
import { AgentToggle, slotTitle, type TileSlot } from './AgentTile'
import { holds, shortAge, type ItemRow, type LastUsed, type Place, type Slot, type SlotState } from './item-rows'

// A row of a list, inside a `group/listbox`: no lines between rows, and a frame around the selected one only.
export const ROW =
  'group/row relative flex h-14 items-center gap-4 rounded-xl px-3 transition-colors duration-75 ring-inset hover:bg-card aria-selected:bg-card aria-selected:ring-1 aria-selected:ring-tile-line group-focus-visible/listbox:aria-selected:ring-2 group-focus-visible/listbox:aria-selected:ring-ring'

export const COLUMN = { used: 'hidden w-24 shrink-0 @[520px]/list:block' }
// One column for all agents, however many there are (LB8). `placesOf` counts with the width it has for more than two.
export const agentsColumn = (count: number) => (count > 2 ? 'w-52 shrink-0 @[760px]/list:w-76' : 'w-36 shrink-0 @[760px]/list:w-44')
// The name of a group of rows: one size above the names under it, so that it never reads as one of them.
export const GROUP_TITLE = 'text-lg font-medium'
// What a row offers under the pointer; each list gives the width.
export const ACTIONS = 'hidden shrink-0 @[760px]/list:flex'
export const ROW_ACTIONS = 'invisible items-center justify-end gap-1 text-muted-foreground group-hover/row:visible'

const STATE_WORDS: Partial<Record<SlotState, string>> = { has: 'Has it', via: "Reads another agent's folder", missing: 'Missing', unknown: 'Not known' }

export const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 })

// An icon with a figure or one word right beside it, and the full words in a hint.
export function Short({ icon, hint, muted = false, children }: { icon?: ReactNode; hint: string; muted?: boolean; children: string }) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <span
            className={cn('flex h-5 w-fit items-center gap-1.5 whitespace-nowrap tabular-nums [&_svg]:size-3.5 [&_svg]:stroke-[1.75] [&_svg:not([class*=text-])]:text-muted-foreground', muted && 'text-muted-foreground')}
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

const counted = (n: number, unit: string) => `${n.toLocaleString('en')} ${unit}${n === 1 ? '' : 's'}`

// `count` is what the agent's cell counts, sessions or runs; null when it counts nothing. `column` is its width.
// `bare` leaves out the word for a figure that agent never has.
export function AgentCell<S extends TileSlot & { cell: ItemCell | HookCell }>({ slot, count, column, unit, bare = false, item, busy, onToggle }: {
  slot: S
  count: number | null
  column: string
  unit?: 'session' // says in a hint what the figure counts, where no header does
  bare?: boolean
  item: string
  busy: boolean
  onToggle: (slot: S) => void
}) {
  const { cell } = slot
  if (slot.state === 'notRead') {
    return (
      <span className={cn('flex', column)}>
        <Tooltip>
          <TooltipTrigger render={<span className="flex size-6" />}>
            <AgentToggle slot={slot} item={item} busy={busy} onToggle={onToggle} />
          </TooltipTrigger>
          <TooltipContent>{slotTitle(slot)}</TooltipContent>
        </Tooltip>
      </span>
    )
  }
  return (
    <span className={cn('flex items-center gap-2', column)}>
      <AgentToggle slot={slot} item={item} busy={busy} state={STATE_WORDS[slot.state]} invites onToggle={onToggle} />
      {holds(slot) && count !== null && unit && <Short hint={counted(count, unit)} muted={count === 0}>{compact.format(count)}</Short>}
      {holds(slot) && count !== null && !unit && <span className={cn('tabular-nums', count === 0 && 'text-muted-foreground')}>{compact.format(count)}</span>}
      {holds(slot) && count === null && !bare && (
        <Short hint={cell.state === 'scanning' ? 'Scanning the session logs' : `Unmeasurable${cell.state === 'unmeasurable' ? `: ${cell.reason}` : ''}`} muted>
          {cell.state === 'scanning' ? '…' : 'n/a'}
        </Short>
      )}
    </span>
  )
}

// Every agent of a skill or subagent in one cell (LB8): its logo and right beside it its sessions, read as one (LB4), the
// most used first, then the dashed logos of the agents that lack it. What does not fit is behind "+N", which stands with the
// figures when it hides one, so that it does not read as one more agent that lacks the item.
export function AgentsCell({ row, busy, onToggle }: { row: ItemRow; busy: boolean; onToggle: (slot: Slot) => void }) {
  const slotOf = (id: string) => row.slots.find((s) => s.agent.id === id)!
  const more = (at: 'narrow' | 'wide', withFigures: boolean) => {
    const hidden = row.places.filter((p) => !p[at])
    if (hidden.some((p) => p.figure) !== withFigures) return null
    return <MoreAgents slots={hidden.map((p) => slotOf(p.agent))} className={at === 'wide' ? 'hidden @[760px]/list:block' : '@[760px]/list:hidden'} />
  }
  const draw = (p: Place) => {
    if (!p.wide) return null
    const slot = slotOf(p.agent)
    return (
      <AgentCell
        key={p.agent}
        slot={slot}
        // An agent added under the pointer gets its figure when the pointer leaves, so that no logo beside it moves.
        count={p.figure && slot.cell.state === 'counted' ? slot.cell.sessions : null}
        unit="session"
        bare={!p.figure}
        column={cn('shrink-0', p.figure && 'min-w-16 @[760px]/list:min-w-18', !p.narrow && 'hidden @[760px]/list:flex')}
        item={row.name}
        busy={busy}
        onToggle={onToggle}
      />
    )
  }
  return (
    <span className={cn('flex items-center gap-2', agentsColumn(row.slots.length))}>
      {row.places.filter((p) => p.figure).map(draw)}
      {more('narrow', true)}
      {more('wide', true)}
      {row.places.filter((p) => !p.figure).map(draw)}
      {more('narrow', false)}
      {more('wide', false)}
    </span>
  )
}

// The agents a row has no room for. They are read here and changed in the panel, which a click on the row opens.
function MoreAgents({ slots, className }: { slots: Slot[]; className: string }) {
  if (slots.length === 0) return null
  const say = ({ state, cell }: Slot) =>
    state === 'missing' ? 'Missing' : state === 'unknown' ? 'Not known' : cell.state === 'counted' ? counted(cell.sessions, 'session') : cell.state === 'scanning' ? 'Scanning' : 'Unmeasurable'
  return (
    <Tooltip>
      <TooltipTrigger render={<span className={cn('text-muted-foreground tabular-nums', className)} />}>
        <span aria-hidden>+{slots.length}</span>
        <span className="sr-only">{slots.map((s) => `${s.agent.name}: ${say(s)}`).join('. ')}</span>
      </TooltipTrigger>
      <TooltipContent className="px-3 py-2">
        <span className="flex min-w-36 flex-col gap-1 font-normal tabular-nums">
          {slots.map((s) => (
            <span key={s.agent.id} className="flex justify-between gap-4">
              <span>{s.agent.name}</span>
              <span>{say(s)}</span>
            </span>
          ))}
        </span>
      </TooltipContent>
    </Tooltip>
  )
}

// Said as short as a figure, so that every row keeps the same rhythm (LB4). Each has its words in a hint.
export function LastUsedCell({ used, verb, now }: { used: LastUsed; verb: 'used' | 'ran'; now: Date }) {
  const say = {
    ran: used.day
      ? { icon: <Clock />, text: shortAge(used.day, now), hint: `Last ${verb} ${used.label.toLowerCase()}` }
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

export function ReadOnlyLock({ hint }: { hint: string }) {
  return (
    <Tooltip>
      <TooltipTrigger render={<span className="shrink-0" />}>
        <Lock className="size-3 text-muted-foreground" strokeWidth={1.75} role="img" aria-label="Read-only" />
      </TooltipTrigger>
      <TooltipContent>{hint}</TooltipContent>
    </Tooltip>
  )
}

// An action of the row under the pointer: an icon alone, with its words in a hint. The panel is the keyboard path, as for
// the logos.
export function RowAction({ label, hint, icon, busy, onClick }: { label: string; hint: string; icon: ReactNode; busy: boolean; onClick: () => void }) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            size="icon"
            tabIndex={-1}
            disabled={busy}
            aria-label={label}
            className="[&_svg]:size-3.5 [&_svg]:stroke-[1.75]"
            onClick={(e) => {
              e.stopPropagation()
              if (e.detail < 2) onClick()
            }}
          />
        }
      >
        {icon}
      </TooltipTrigger>
      <TooltipContent>{hint}</TooltipContent>
    </Tooltip>
  )
}
