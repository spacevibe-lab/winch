import { useState, type ReactNode } from 'react'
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
import { holds } from '../equipment/item-rows'
import { removalLine, whenText, type HookRow, type HookSlot } from './hook-rows'

const list = new Intl.ListFormat('en', { type: 'conjunction' })

// Winch copies hooks into Claude Code only (HK1), so a removal elsewhere has no other way back.
function undoText(slots: HookSlot[], it: string): string {
  const oneWay = [...new Set(slots.filter((s) => s.agent.id !== 'claude').map((s) => s.agent.name))]
  return oneWay.length === 0 ? 'You can undo this.' : `Only Undo brings ${it} back to ${list.format(oneWay)}, because Winch does not copy hooks there.`
}

function Confirm({ title, text, lines, ready, busy, onClose, onRemove, children }: {
  title: string
  text: string
  lines: { key: string; text: string }[]
  ready: boolean
  busy: boolean
  onClose: () => void
  onRemove: () => void
  children?: ReactNode
}) {
  return (
    <AlertDialog open onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="max-w-full truncate" title={title}>{title}</AlertDialogTitle>
          <AlertDialogDescription>{text}</AlertDialogDescription>
        </AlertDialogHeader>
        {children}
        {lines.length > 0 && (
          <div className="flex min-w-0 flex-col gap-1 text-xs text-muted-foreground">
            <span>Removes</span>
            <ul className="flex max-h-32 flex-col gap-1 overflow-y-auto" aria-label="Removes">
              {lines.map((l) => (
                <li key={l.key} className="font-mono wrap-anywhere text-foreground">{l.text}</li>
              ))}
            </ul>
          </div>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel size="lg">Cancel</AlertDialogCancel>
          <AlertDialogAction size="lg" disabled={busy || !ready} onClick={onRemove}>
            Remove
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

// Asks which agents lose the hook. Opened from Remove… with more than one agent, nothing is ticked (RD-R11); opened from a
// logo, `asked` holds that agent.
export function RemoveHookDialog({ row, asked, busy, short, onClose, onRemove }: {
  row: HookRow
  asked: string[]
  busy: boolean
  short: (path: string) => string
  onClose: () => void
  onRemove: (agentIds: string[]) => void
}) {
  const choices = row.slots.filter(holds)
  const [ticked, setTicked] = useState<string[]>(() => (choices.length === 1 ? [choices[0].agent.id] : asked))
  // The list can refresh under the open dialog, so a tick counts only while its agent still has the hook.
  const going = choices.filter((s) => ticked.includes(s.agent.id))
  const ids = going.map((s) => s.agent.id)
  return (
    <Confirm
      title={`Remove ${row.name}?`}
      text={going.length === 0 ? 'Choose where to remove it from. You can undo this.' : `${list.format(going.map((s) => s.agent.name))} will no longer run it on ${whenText(row)}. No script is deleted. ${undoText(going, 'it')}`}
      lines={going.map((s) => ({ key: s.agent.id, text: removalLine(row, s, short) }))}
      ready={going.length > 0}
      busy={busy}
      onClose={onClose}
      onRemove={() => onRemove(ids)}
    >
      {choices.length > 1 && (
        <div className="flex flex-col gap-2">
          {choices.map(({ agent, sameFile }) => (
            <label key={agent.id} className="flex items-start gap-2">
              <Checkbox className="mt-0.5" checked={ids.includes(agent.id)} onCheckedChange={(on) => setTicked(on ? [...ids, agent.id, ...sameFile] : ids.filter((id) => id !== agent.id && !sameFile.includes(id)))} />
              {agent.name}
            </label>
          ))}
        </div>
      )}
    </Confirm>
  )
}

export function RemoveDeadDialog({ rows, busy, short, onClose, onRemove }: {
  rows: HookRow[]
  busy: boolean
  short: (path: string) => string
  onClose: () => void
  onRemove: () => void
}) {
  const going = rows.flatMap((row) => row.slots.filter(holds).map((slot) => ({ row, slot })))
  const agents = [...new Set(going.map(({ slot }) => slot.agent.name))]
  const it = rows.length === 1 ? 'it' : 'them'
  return (
    <Confirm
      title={`Remove ${rows.length} ${rows.length === 1 ? 'hook' : 'hooks'}?`}
      text={`${rows.length === 1 ? 'Its script is' : 'Their scripts are'} missing. ${list.format(agents)} will no longer try to run ${it}. ${undoText(going.map((g) => g.slot), it)}`}
      lines={going.map(({ row, slot }) => ({ key: `${row.key} ${slot.agent.id}`, text: removalLine(row, slot, short) }))}
      ready
      busy={busy}
      onClose={onClose}
      onRemove={onRemove}
    />
  )
}
