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
import { UNDO_MS } from '../loadout'
import { removalsByFile, runsText, whenText, type HookRow, type HookSlot, type Removal } from './hook-rows'

const list = new Intl.ListFormat('en', { type: 'conjunction' })

const UNDO = `You can undo this for ${UNDO_MS / 1000} seconds.`

// What a removal takes for good once Undo is gone: `gone` when no agent has the hook any more, else the agents Winch cannot
// copy it back to (HK1: it copies hooks into Claude Code only).
function undoText(it: string, gone: boolean, oneWay: string[] = []): string {
  if (gone) return `${UNDO} After that, Winch cannot bring ${it} back.`
  return oneWay.length === 0 ? UNDO : `${UNDO} After that, Winch cannot bring ${it} back to ${list.format(oneWay)}, because it does not add hooks there.`
}

// The hook also stands in a file Winch only reads, so its agent goes on running it.
const keepsText = (slot: HookSlot, it: string, short: (path: string) => string) => `${slot.agent.name} keeps ${it} in ${short(slot.keeps!)}, which Winch does not change.`
// Which agents stop running it. One whose hook files were not all read may have it there too. `it` names the hooks a slot
// stands for: in a bulk removal the agents that stop and those that may not can lose different ones.
function stopsText(slots: HookSlot[], stops: (own: HookSlot[]) => string, it: (own: HookSlot[]) => string): string {
  const named = (own: HookSlot[]) => list.format(new Set(own.map((s) => s.agent.name)))
  const [known, partly] = [slots.filter((s) => !s.keeps && !s.partlyRead), slots.filter((s) => !s.keeps && s.partlyRead)]
  return sentences(known.length > 0 && `${named(known)} ${stops(known)}.`, partly.length > 0 && `${named(partly)} may still have ${it(partly)}, because some of its hook files could not be read.`)
}
const sentences = (...parts: (string | false | undefined)[]) => parts.filter(Boolean).join(' ')

// One light frame around the hooks of each file, so that they read as things that go and not as commands that will run.
function RemovalList({ going, short }: { going: Removal[]; short: (path: string) => string }) {
  const hooks = new Set(going.map(({ row }) => row.key)).size
  // Two hooks that read the same are told apart by their commands.
  const alike = Map.groupBy(new Set(going.map(({ row }) => row)), (row) => JSON.stringify([row.name, whenText(row)]))
  const twins = new Set([...alike.values()].filter((own) => own.length > 1).flat())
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
                  {twins.has(removal.row) && <span className="font-mono">{short(removal.row.command)}</span>}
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
  const kept = row.slots.find((s) => s.keeps)
  const gone = row.slots.filter(holds).every((s) => !s.keeps && ids.includes(s.agent.id))
  const text =
    going.length === 0
      ? `Choose where to remove it from. ${UNDO}`
      : sentences(
          stopsText(going, () => `will no longer run it on ${whenText(row)}`, () => 'it'),
          kept && keepsText(kept, 'it', short),
          'No script is deleted.',
          undoText('it', gone, going.filter((s) => s.agent.id !== 'claude' && !s.keeps).map((s) => s.agent.name)),
        )
  return (
    <Confirm
      title={`Remove ${row.name}?`}
      text={text}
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

// `left`: how many hooks of the same script stay, because Winch only reads the files they stand in.
export function RemoveDeadDialog({ rows, left = 0, busy, short, onClose, onRemove }: {
  rows: HookRow[]
  left?: number
  busy: boolean
  short: (path: string) => string
  onClose: () => void
  onRemove: () => void
}) {
  const going = rows.flatMap((row) => row.slots.filter((s) => s.removable).map((slot) => ({ row, slot })))
  const kept = rows.flatMap((row) => row.slots.find((s) => s.keeps) ?? [])
  const it = rows.length === 1 ? 'it' : 'them'
  const some = (n: number) => (n === rows.length ? it : `${n} of them`)
  const those = (own: HookSlot[]) => some(rows.filter((r) => r.slots.some((s) => own.includes(s))).length)
  return (
    <Confirm
      title={`Remove ${rows.length} ${rows.length === 1 ? 'hook' : 'hooks'}?`}
      text={sentences(
        `${rows.length === 1 ? 'Its script is' : 'Their scripts are'} missing.`,
        stopsText(going.map(({ slot }) => slot), (own) => `will no longer try to run ${those(own)}`, those),
        kept.length > 0 && keepsText(kept[0], some(kept.length), short),
        left > 0 && `${left} more ${left === 1 ? 'stays' : 'stay'}, in files Winch does not change.`,
        undoText(some(rows.length - kept.length), kept.length < rows.length),
      )}
      going={going}
      short={short}
      ready
      busy={busy}
      onClose={onClose}
      onRemove={onRemove}
    />
  )
}
