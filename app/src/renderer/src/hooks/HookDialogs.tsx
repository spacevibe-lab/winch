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
import { whenText, type HookRow } from './hook-rows'

const copyText = (n: number) => (n > 1 ? ` (${n} copies)` : '')
const copiesOf = (row: HookRow) => copyText(Math.max(...row.slots.map((s) => s.copies)))

const list = new Intl.ListFormat('en', { type: 'conjunction' })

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
          <AlertDialogTitle className="max-w-full truncate">{title}</AlertDialogTitle>
          <AlertDialogDescription>{text} You can undo this.</AlertDialogDescription>
        </AlertDialogHeader>
        {children}
        {lines.length > 0 && (
          <div className="flex min-w-0 flex-col gap-1 text-xs text-muted-foreground">
            <span>Removes</span>
            <ul className="flex max-h-32 flex-col gap-1 overflow-y-auto" aria-label="Removes">
              {lines.map((l) => (
                <li key={l.key} className="font-mono break-all text-foreground">{l.text}</li>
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
      text={going.length === 0 ? 'Choose where to remove it from.' : `${list.format(going.map((s) => s.agent.name))} will no longer run it on ${whenText(row)}. No script is deleted.`}
      lines={going.map((s) => ({ key: s.agent.id, text: `${whenText(row)} in ${short(s.file!)}${copyText(s.copies)}` }))}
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

export function RemoveDeadDialog({ rows, busy, onClose, onRemove }: { rows: HookRow[]; busy: boolean; onClose: () => void; onRemove: () => void }) {
  const agents = [...new Set(rows.flatMap((r) => r.slots.filter(holds).map((s) => s.agent.name)))]
  return (
    <Confirm
      title={`Remove ${rows.length} ${rows.length === 1 ? 'hook' : 'hooks'}?`}
      text={`${rows.length === 1 ? 'Its script is' : 'Their scripts are'} missing. ${list.format(agents)} will no longer try to run ${rows.length === 1 ? 'it' : 'them'}.`}
      lines={rows.map((r) => ({ key: r.key, text: `${r.name} on ${whenText(r)}${copiesOf(r)}` }))}
      ready
      busy={busy}
      onClose={onClose}
      onRemove={onRemove}
    />
  )
}
