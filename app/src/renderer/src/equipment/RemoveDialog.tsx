import { useState } from 'react'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Checkbox } from '@/components/ui/checkbox'
import { holds, planRemoval, type Copies, type ItemRow } from './item-rows'

const list = new Intl.ListFormat('en', { type: 'conjunction' })

// Asks which agents lose the item and names every path that goes. Opened from Remove… with more than one agent, nothing
// is ticked (RD-R11); opened from a logo, `asked` holds the agents that click is about. Agents that read one shared file are ticked together, because the core removes that file from all or none.
export function RemoveDialog({ row, asked: clicked, copies, busy, short, onClose, onRemove }: {
  row: ItemRow
  asked: string[]
  copies: Copies
  busy: boolean
  short: (path: string) => string
  onClose: () => void
  onRemove: (agentIds: string[]) => void
}) {
  const plans = new Map(row.slots.filter(holds).map((s) => [s.agent.id, planRemoval(row, copies, [s.agent.id])]))
  const choices = row.slots.filter((s) => plans.has(s.agent.id))
  const [ticked, setTicked] = useState<string[]>(() => (choices.length === 1 ? choices.map((s) => s.agent.id) : clicked))
  // The list can refresh under the open dialog, so a tick counts only while its agent still has the item.
  const asked = ticked.filter((id) => plans.has(id) && !plans.get(id)!.blocked)
  const plan = planRemoval(row, copies, asked)
  const nameOf = (id: string) => row.slots.find((s) => s.agent.id === id)?.agent.name ?? id
  const gone = plan.lost.filter((id) => !plan.unsure.includes(id))
  const ready = asked.length > 0 && !plan.blocked

  const toggle = (id: string, on: boolean) =>
    setTicked(on ? [...new Set([...asked, ...plans.get(id)!.agents])] : asked.filter((other) => !plans.get(other)!.agents.includes(id)))

  return (
    <AlertDialog open onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="max-w-full truncate">Remove {row.name}?</AlertDialogTitle>
          <AlertDialogDescription>
            {!ready && 'Choose where to remove it from. '}
            {ready && gone.length > 0 && `${list.format(gone.map(nameOf))} will no longer have it. `}
            {ready && plan.unsure.length > 0 && `${list.format(plan.unsure.map(nameOf))} may still have it, because some of ${plan.unsure.length === 1 ? 'its' : 'their'} files could not be read. `}
            You can undo this.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {(choices.length > 1 || !ready) && (
          <div className="flex flex-col gap-2">
            {choices.map(({ agent }) => {
              const own = plans.get(agent.id)!
              const others = own.agents.filter((id) => id !== agent.id)
              return (
                <label key={agent.id} className="flex items-start gap-2">
                  <Checkbox
                    className="mt-0.5"
                    disabled={Boolean(own.blocked)}
                    checked={plan.agents.includes(agent.id)}
                    onCheckedChange={(on) => toggle(agent.id, on)}
                  />
                  <span className="flex min-w-0 flex-col">
                    {agent.name}
                    {(own.blocked || others.length > 0) && (
                      <span className="text-xs text-muted-foreground">
                        {own.blocked
                          ? `Cannot be removed: ${own.blocked}`
                          : `${list.format(others.map(nameOf))} ${others.length === 1 ? 'reads' : 'read'} a file that goes, so it goes from ${others.length === 1 ? 'both' : 'all of them'}`}
                      </span>
                    )}
                  </span>
                </label>
              )
            })}
          </div>
        )}
        {ready && (
          <div className="flex min-w-0 flex-col gap-1 text-xs text-muted-foreground">
            <span>Removes</span>
            <ul className="flex max-h-32 flex-col gap-1 overflow-y-auto" aria-label="Removes">
              {plan.paths.map((path) => (
                <li key={path} className="font-mono break-all text-foreground">{short(path)}</li>
              ))}
            </ul>
          </div>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel size="lg">Cancel</AlertDialogCancel>
          <AlertDialogAction size="lg" disabled={busy || !ready} onClick={() => onRemove(plan.agents)}>
            Remove
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
