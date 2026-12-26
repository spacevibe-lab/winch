// The parts of a row that every equipment list shares: the row itself, its columns and what stands in them (LB1, LB4).
import type { ReactNode } from 'react'
import { CalendarPlus, Clock, Lock } from 'lucide-react'
import { cn } from 'cn'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import type { HookCell } from '@shared/wire'
import { AgentToggle, type TileSlot } from './AgentTile'
import { compact, holds, sessionCount, sessionsShown, shortAge, type ItemRow, type LastUsed, type Slot, type SlotState } from './item-rows'

// A row of a list, inside a `group/listbox`: no lines between rows, and a frame around the selected one only.
export const ROW =
  'group/row relative flex h-14 items-center gap-4 rounded-xl px-3 transition-colors duration-75 ring-inset hover:bg-card aria-selected:bg-card aria-selected:ring-1 aria-selected:ring-tile-line group-focus-visible/listbox:aria-selected:ring-2 group-focus-visible/listbox:aria-selected:ring-ring'

export const COLUMN = { sessions: 'w-20 shrink-0', used: 'hidden w-24 shrink-0 @[520px]/list:block' }
// The name of a group of rows: one size above the names under it, so that it never reads as one of them.
export const GROUP_TITLE = 'text-lg font-medium'
// What a row offers under the pointer; each list gives the width.
export const ACTIONS = 'hidden shrink-0 @[760px]/list:flex'
export const ROW_ACTIONS = 'invisible items-center justify-end gap-1 text-muted-foreground group-hover/row:visible'

export { compact } from './item-rows'

const STATE_WORDS: Partial<Record<SlotState, string>> = { has: 'Has it', via: "Reads another agent's folder", missing: 'Missing', unknown: 'Not known' }

// A command or a name out of a file in the order of its characters: letters written from right to left would move the rest.
export const LITERAL = '[direction:ltr] [unicode-bidi:bidi-override]'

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

// `count` is what the agent's cell counts; null when it counts nothing. `column` is its width. `bare` leaves out the word
// for a figure that agent never has.
export function AgentCell<S extends TileSlot & { cell: HookCell }>({ slot, stateText = STATE_WORDS[slot.state], count, column, bare = false, item, busy, onToggle }: {
  slot: S
  stateText?: string // what the logo means
  count: number | null
  column: string
  bare?: boolean
  item: string
  busy: boolean
  onToggle: (slot: S) => void
}) {
  const { cell } = slot
  return (
    <span className={cn('flex items-center gap-2', column)}>
      <AgentToggle slot={slot} item={item} busy={busy} state={stateText} invites onToggle={onToggle} />
      {holds(slot) && count !== null && <span className={cn('tabular-nums', count === 0 && 'text-muted-foreground')}>{compact.format(count)}</span>}
      {holds(slot) && count === null && !bare && (
        <Short hint={cell.state === 'scanning' ? 'Scanning the session logs' : `Unmeasurable${cell.state === 'unmeasurable' ? `: ${cell.reason}` : ''}`} muted>
          {cell.state === 'scanning' ? '…' : 'n/a'}
        </Short>
      )}
    </span>
  )
}

// What a skill's or subagent's logo says before what a click does: how often that agent used it, where the logs say.
export const useOf = ({ state, cell }: Slot): string | null =>
  (holds({ state }) && cell.state === 'counted' ? `${state === 'via' ? `${STATE_WORDS.via}, ` : ''}${sessionCount(cell.sessions)}` : STATE_WORDS[state]) ?? null

// The sessions of all agents together; whose they are is in the hint.
export function SessionsCell({ row }: { row: ItemRow }) {
  const { text, hint, muted } = sessionsShown(row)
  return (
    <span className={COLUMN.sessions}>
      <Short hint={hint} muted={muted}>{text}</Short>
    </span>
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
    unmeasurable: { icon: <Clock />, text: 'n/a', hint: used.why ? `Unmeasurable: ${used.why}` : 'Unmeasurable' },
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
