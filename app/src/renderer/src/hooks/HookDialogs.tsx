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
import { UNDO_MS } from '../loadout'
import { removalsByFile, runsText, whenText, type HookRow, type HookSlot, type Removal } from './hook-rows'

const list = new Intl.ListFormat('en', { type: 'conjunction' })

const UNDO = `You can undo this for ${UNDO_MS / 1000} seconds.`

// Winch copies hooks into Claude Code only (HK1), so a removal elsewhere has no other way back.
function undoText(slots: HookSlot[], it: string): string {
  const oneWay = [...new Set(slots.filter((s) => s.agent.id !== 'claude').map((s) => s.agent.name))]
  return oneWay.length === 0 ? UNDO : `${UNDO} After that, Winch cannot bring ${it} back to ${list.format(oneWay)}, because it does not copy hooks there.`
}

// Which agents stop running it, and which one still does, because the hook stands in a file Winch only reads too.
function lossText(slots: HookSlot[], stops: string, it: string, short: (path: string) => string): string {
  const named = (own: HookSlot[]) => list.format(new Set(own.map((s) => s.agent.name)))
  const [stays, goes] = [slots.filter((s) => s.keeps), slots.filter((s) => !s.keeps)]
  return [goes.length > 0 && `${named(goes)} ${stops}.`, stays.length > 0 && `${named(stays)} still has ${it} in ${short(stays[0].keeps!)}, which Winch only reads.`].filter(Boolean).join(' ')
}

// One light frame around the hooks of each file, so that they read as things that go and not as commands that will run.
function RemovalList({ going, short }: { going: Removal[]; short: (path: string) => string }) {
  const hooks = new Set(going.map(({ row }) => row.key)).size
  return (
    <div className="flex min-w-0 flex-col gap-2 text-xs text-muted-foreground">
      <span id="hooks-to-remove">Hooks to remove ({hooks})</span>
      <div className="scroll-fade-b flex max-h-[40vh] flex-col gap-3 overflow-y-auto" role="group" aria-labelledby="hooks-to-remove">
        {removalsByFile(going).map(([file, own]) => (
          <div key={file} className="flex flex-col gap-1.5">
            <ul className="rounded-lg border" aria-label={`From ${short(file)}`}>
              {own.map((removal) => (
                <li key={removal.row.key} className="flex flex-col gap-0.5 border-b px-3 py-2 wrap-anywhere last:border-b-0">
                  <span className="font-mono text-foreground">{removal.row.name}</span>
                  <span>{runsText(removal)}</span>
                </li>
              ))}
            </ul>
            <span className="wrap-anywhere">
              From <span className="font-mono">{short(file)}</span>
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

function Confirm({ title, text, going, short, ready, busy, onClose, onRemove, children }: {
  title: string
  text: string
  going: Removal[]
  short: (path: string) => string
  ready: boolean
  busy: boolean
  onClose: () => void
  onRemove: () => void
  children?: ReactNode
}) {
  return (
    <AlertDialog open onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader className="min-w-0">
          <AlertDialogTitle className="max-w-full truncate" title={title}>{title}</AlertDialogTitle>
          <AlertDialogDescription className="wrap-anywhere">{text}</AlertDialogDescription>
        </AlertDialogHeader>
        {children}
        {going.length > 0 && <RemovalList going={going} short={short} />}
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
  const choices = row.slots.filter((s) => s.removable)
  const [ticked, setTicked] = useState<string[]>(() => (choices.length === 1 ? [choices[0].agent.id] : asked))
  // The list can refresh under the open dialog, so a tick counts only while its agent still has the hook.
  const going = choices.filter((s) => ticked.includes(s.agent.id))
  const ids = going.map((s) => s.agent.id)
  return (
    <Confirm
      title={`Remove ${row.name}?`}
      text={going.length === 0 ? `Choose where to remove it from. ${UNDO}` : `${lossText(going, `will no longer run it on ${whenText(row)}`, 'it', short)} No script is deleted. ${undoText(going, 'it')}`}
      going={going.map((slot) => ({ row, slot }))}
      short={short}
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
  const going = rows.flatMap((row) => row.slots.filter((s) => s.removable).map((slot) => ({ row, slot })))
  const slots = going.map(({ slot }) => slot)
  const it = rows.length === 1 ? 'it' : 'them'
  return (
    <Confirm
      title={`Remove ${rows.length} ${rows.length === 1 ? 'hook' : 'hooks'}?`}
      text={`${rows.length === 1 ? 'Its script is' : 'Their scripts are'} missing. ${lossText(slots, `will no longer try to run ${it}`, it, short)} ${undoText(slots, it)}`}
      going={going}
      short={short}
      ready
      busy={busy}
      onClose={onClose}
      onRemove={onRemove}
    />
  )
}
