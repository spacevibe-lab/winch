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
import { losers, type ItemRow } from './item-rows'

const list = new Intl.ListFormat('en', { type: 'conjunction' })

// Asks which agents lose the item. Mounted anew each time it opens, so every agent starts ticked.
export function RemoveDialog({ row, busy, onClose, onRemove }: {
  row: ItemRow
  busy: boolean
  onClose: () => void
  onRemove: (agentIds: string[]) => void
}) {
  const choices = row.slots.filter((s) => s.removable)
  const [picked, setPicked] = useState(() => choices.map((s) => s.agent.id))
  const lost = losers(row, picked)
  const names = row.slots.filter((s) => lost.includes(s.agent.id)).map((s) => s.agent.name)

  return (
    <AlertDialog open onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Remove {row.name}?</AlertDialogTitle>
          <AlertDialogDescription>
            {names.length > 0 ? `${list.format(names)} will no longer have it. ` : 'Pick at least one agent. '}
            You can undo this.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {choices.length > 1 && (
          <div className="flex flex-col gap-2">
            {choices.map(({ agent }) => (
              <label key={agent.id} className="flex items-center gap-2">
                <Checkbox
                  checked={picked.includes(agent.id)}
                  onCheckedChange={(on) => setPicked((p) => (on ? [...p, agent.id] : p.filter((id) => id !== agent.id)))}
                />
                {agent.name}
              </label>
            ))}
          </div>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel size="lg">Cancel</AlertDialogCancel>
          <AlertDialogAction size="lg" disabled={busy || picked.length === 0} onClick={() => onRemove(picked)}>
            Remove
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
