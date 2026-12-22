import { Link2 } from 'lucide-react'
import { cn } from 'cn'
import { AgentMark } from '@/components/agent-mark'
import { holds, type Slot } from './item-rows'

export function slotTitle(slot: Slot): string {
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

// One agent on a row or in the detail panel: filled when it has the item, dashed when not, empty when Winch cannot say.
export function AgentTile({ slot, className }: { slot: Slot; className?: string }) {
  if (slot.state === 'notRead') return <span className={cn('size-6', className)} role="img" aria-label={slotTitle(slot)} />
  return (
    <span
      role="img"
      aria-label={slotTitle(slot)}
      className={cn(
        'relative grid size-6 shrink-0 place-items-center rounded-md',
        holds(slot) ? 'bg-tile text-foreground' : 'border border-dashed border-tile-line text-muted-foreground/60',
        className,
      )}
    >
      {slot.state === 'unknown' ? <span aria-hidden>?</span> : <AgentMark id={slot.agent.id} name={slot.agent.name} />}
      {slot.state === 'via' && (
        <span className="absolute -right-0.5 -bottom-0.5 grid size-3 place-items-center rounded-full bg-card text-foreground ring-1 ring-hover-line">
          <Link2 className="size-2" strokeWidth={2.25} aria-hidden />
        </span>
      )}
    </span>
  )
}
