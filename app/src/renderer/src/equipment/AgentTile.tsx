import { Clock, Link2, Minus, Plus } from 'lucide-react'
import { cn } from 'cn'
import { AgentMark } from '@/components/agent-mark'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { holds, type Slot } from './item-rows'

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

// One agent's logo: in its own colour when it has the item, grey when not, empty when Winch cannot say. The frame, filled
// or dashed, means a click does something; "?" keeps a dashed one.
export function AgentTile({ slot, className }: { slot: TileSlot; className?: string }) {
  if (slot.state === 'notRead') return <span className={cn('size-6', className)} role="img" aria-label={slotTitle(slot)} />
  const has = holds(slot)
  // A `look` is a state (turned off, waiting), so its solid outline stays also where a click does nothing.
  const framed = slot.toggle.does !== 'none' || slot.state === 'unknown'
  return (
    <span
      role="img"
      aria-label={slotTitle(slot)}
      className={cn(
        'relative grid size-6 shrink-0 place-items-center rounded-md',
        has ? 'text-foreground' : slot.state === 'unknown' ? 'text-muted-foreground' : 'text-muted-foreground/60',
        slot.look ? 'border border-tile-line' : framed && (has ? 'bg-tile' : 'border border-dashed border-tile-line'),
        className,
      )}
    >
      {slot.state === 'unknown' ? <span aria-hidden>?</span> : <AgentMark id={slot.agent.id} name={slot.agent.name} plain={!has} />}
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
// `state` says first what the logo means, on a page with no legend. With `invites`, a missing item's
// logo carries a small "+" on its corner, and both light up while the pointer is on its row (a `group/row`).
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
  if (slot.state === 'notRead') return <AgentTile slot={slot} />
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
          className={cn('group-hover/toggle:hidden', invites && adds && 'group-hover/row:border-solid group-hover/row:border-hover-line group-hover/row:bg-raised group-hover/row:text-foreground')}
        />
        {invites && adds && (
          <span className="absolute -right-1 -bottom-1 grid size-3 place-items-center rounded-full bg-muted-foreground text-background group-hover/row:bg-foreground group-hover/toggle:hidden" aria-hidden>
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
