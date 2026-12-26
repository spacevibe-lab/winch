import type { CSSProperties } from 'react'
import { Clock, Link2, Minus, Plus } from 'lucide-react'
import { cn } from 'cn'
import { AgentMark } from '@/components/agent-mark'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { holds, logoPlaces, type Slot } from './item-rows'

// What the logo needs of a slot; the Hooks page has slots of its own. `title` replaces the words for the state, and
// `hint` is said after "Add to <agent>".
export type TileSlot = Pick<Slot, 'agent' | 'state' | 'toggle'> & Partial<Pick<Slot, 'alsoReads' | 'copyDrops'>> & { title?: string; hint?: string; look?: 'off' | 'waiting' }

export function slotTitle(slot: TileSlot): string {
  if (slot.title) return `${slot.agent.name}: ${slot.title}`
  switch (slot.state) {
    case 'has':
      return `${slot.agent.name}: has it`
    case 'via':
      return `${slot.agent.name}: reads it from another agent's folder`
    case 'missing':
      return `${slot.agent.name}: missing`
    case 'unknown':
      return `${slot.agent.name}: not known, some of its files could not be read`
    case 'notRead':
      return `${slot.agent.name}: Winch does not read its project folders`
  }
}

// One agent's logo: bright on a filled square when it has the item, dim when not (LB9), "?" when Winch cannot say, and a
// short line where it does not look.
export function AgentTile({ slot, className }: { slot: TileSlot; className?: string }) {
  const has = holds(slot)
  return (
    <span
      role="img"
      aria-label={slotTitle(slot)}
      className={cn(
        'relative grid size-6 shrink-0 place-items-center rounded-md',
        has ? 'text-foreground' : slot.state === 'missing' ? 'text-muted-foreground/60' : 'text-muted-foreground',
        // A `look` (turned off, waiting) has the item, but it does not run: an outline in place of the fill.
        slot.look ? 'border border-tile-line bg-logo-missing' : has ? 'bg-logo' : 'bg-logo-missing group-hover/row:bg-logo-missing-hover group-aria-selected/row:bg-logo-missing-hover',
        className,
      )}
    >
      {slot.state === 'unknown' ? <span aria-hidden>?</span> : slot.state === 'notRead' ? <span className="h-px w-2 bg-muted-foreground" /> : <AgentMark id={slot.agent.id} name={slot.agent.name} plain={!has} />}
      {slot.look === 'waiting' && (
        <span className="absolute -right-0.5 -bottom-0.5 grid size-3 place-items-center rounded-full bg-card text-foreground ring-1 ring-hover-line">
          <Clock className="size-2" strokeWidth={2.25} aria-hidden />
        </span>
      )}
      {slot.state === 'via' && (
        <span className="absolute -right-0.5 -bottom-0.5 grid size-3 place-items-center rounded-full bg-card text-foreground ring-1 ring-hover-line">
          <Link2 className="size-2" strokeWidth={2.25} aria-hidden />
        </span>
      )}
    </span>
  )
}

const list = new Intl.ListFormat('en', { type: 'conjunction' })

function hint({ toggle, alsoReads = [], copyDrops, hint: more }: TileSlot): string | null {
  if (toggle.does !== 'copy') return toggle.why ?? null
  const also = alsoReads.length > 0 && `${list.format(alsoReads)} ${alsoReads.length === 1 ? 'reads' : 'read'} it too`
  return [more, also, copyDrops && 'some fields are dropped'].filter(Boolean).join(' · ') || null
}

// The logo as a switch, the one control every equipment page uses: a click gives the item to the agent or takes it away.
// It turns into "+" or "−" under the pointer. `tabbable` is false in a list, where the detail panel is the keyboard path.
// `state` says first what the logo means, on a page with no legend. With `invites`, a missing item's logo lights up and
// gets a small "+" on its corner while the pointer is on its row (a `group/row`).
export function AgentToggle<S extends TileSlot>({ slot, item, busy, tabbable = false, state, invites = false, onToggle }: {
  slot: S
  item: string
  busy: boolean
  tabbable?: boolean
  state?: string | null
  invites?: boolean
  onToggle: (slot: S) => void
}) {
  const { agent, toggle } = slot
  if (slot.state === 'notRead') {
    return (
      <Tooltip>
        <TooltipTrigger render={<span className="size-6 shrink-0" />}>
          <AgentTile slot={slot} />
        </TooltipTrigger>
        <TooltipContent>{slotTitle(slot)}</TooltipContent>
      </Tooltip>
    )
  }
  if (toggle.does === 'none') {
    return (
      <Tooltip>
        <TooltipTrigger render={<span className="size-6 shrink-0" />}>
          <AgentTile slot={slot} />
        </TooltipTrigger>
        <TooltipContent>
          <span>
            {/* "?" stands in place of the logo, so the hint has to name the agent. */}
            {state && <span className="text-muted-foreground">{slot.state === 'unknown' && `${agent.name}: `}{state} · </span>}
            <span>{toggle.why[0].toUpperCase() + toggle.why.slice(1)}</span>
          </span>
        </TooltipContent>
      </Tooltip>
    )
  }
  const adds = toggle.does === 'copy'
  const Sign = adds ? Plus : Minus
  const more = hint(slot)
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            tabIndex={tabbable ? 0 : -1}
            disabled={busy}
            aria-label={adds ? `Add ${item} to ${agent.name}` : `Remove ${item} from ${agent.name}${toggle.does === 'ask' ? '…' : ''}`}
            className="group/toggle relative size-6 shrink-0 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={(e) => {
              e.stopPropagation()
              // The second click of a double click would take back what the first one did, or land on another row.
              if (e.detail < 2) onToggle(slot)
            }}
          />
        }
      >
        <AgentTile
          slot={slot}
          className={cn('group-hover/toggle:hidden', invites && adds && 'group-hover/row:text-muted-foreground')}
        />
        {invites && adds && (
          <span className="absolute -right-0.5 -bottom-0.5 hidden size-3 place-items-center rounded-full bg-foreground text-background group-hover/row:grid group-hover/toggle:hidden" aria-hidden>
            <Plus className="size-2.5" strokeWidth={2.5} />
          </span>
        )}
        <span className="hidden size-6 place-items-center rounded-md bg-tile-hover text-foreground group-hover/toggle:grid">
          <Sign className="size-3.5" strokeWidth={1.75} aria-hidden />
        </span>
      </TooltipTrigger>
      {/* On one line, so that it stays off the row above. */}
      <TooltipContent className="max-w-xl">
        <span>
          {state && <span className="text-muted-foreground">{state} · </span>}
          <span>
            {adds ? 'Add to' : 'Remove from'} {agent.name}
            {toggle.does === 'ask' && '…'}
            {more && <span className="text-muted-foreground"> · {more}</span>}
          </span>
        </span>
      </TooltipContent>
    </Tooltip>
  )
}

// Every agent of a row, always in the same order, so that one agent is one place in every row (LB9). At rest the logos
// overlap a little and read as one group; while the pointer is on the row they stand apart, each a switch of its own. The
// width is that of the logos apart, so that nothing beside them moves.
export function AgentStrip<S extends TileSlot>({ slots, item, busy, stateOf, onToggle }: {
  slots: S[]
  item: string
  busy: boolean
  stateOf: (slot: S) => string | null
  onToggle: (slot: S) => void
}) {
  const { width, step, tucked } = logoPlaces(slots.length)
  return (
    <span className="relative h-6 shrink-0" style={{ width }}>
      {slots.map((slot, i) => (
        <span
          key={slot.agent.id}
          className={cn(
            'absolute top-0 flex rounded-md ring-1 ring-background transition-transform duration-150 group-hover/row:translate-x-0 group-hover/row:ring-card group-aria-selected/row:ring-card motion-reduce:transition-none -translate-x-(--tuck)',
            (slot.state === 'via' || slot.look) && 'z-1', // the sign on its corner, or its outline, stays whole
          )}
          style={{ left: i * step, '--tuck': `${i * (step - tucked)}px` } as CSSProperties}
        >
          <AgentToggle slot={slot} item={item} busy={busy} state={stateOf(slot)} invites onToggle={onToggle} />
        </span>
      ))}
    </span>
  )
}
