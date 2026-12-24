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
import { holds } from '../equipment/item-rows'
import { UNDO_MS } from '../loadout'
import { isRemote, projectName, type McpRow, type McpSlot } from './mcp-rows'

const list = new Intl.ListFormat('en', { type: 'conjunction' })
const UNDO = `You can undo this for ${UNDO_MS / 1000} seconds.`

const kindText = (slot: McpSlot) => {
  const d = slot.cell.definition ?? null
  const kind = isRemote(d) ? 'Remote server' : d?.transport === 'stdio' ? 'Local server' : 'Server'
  return d?.host ? `${kind} · ${d.host}` : kind
}

// Asks which agents lose the server. Opened from Remove… with more than one agent, nothing is ticked (RD-R11); opened
// from a logo, `asked` holds that agent.
export function RemoveMcpDialog({ row, asked, projects, busy, short, onClose, onRemove }: {
  row: McpRow
  asked: string[]
  projects: string[]
  busy: boolean
  short: (text: string) => string
  onClose: () => void
  onRemove: (agentIds: string[]) => void
}) {
  const choices = row.slots.filter((s) => holds(s) && s.cell.removable)
  const [ticked, setTicked] = useState<string[]>(() => (choices.length === 1 ? [choices[0].agent.id] : asked))
  // The list can refresh under the open dialog, so a tick counts only while its agent still has the server.
  const going = choices.filter((s) => ticked.includes(s.agent.id))
  const ids = going.map((s) => s.agent.id)
  const gone = row.slots.filter(holds).every((s) => ids.includes(s.agent.id))
  const where = row.server.source === 'local' ? ` in ${projectName(row.server.project!, projects, short)}` : ''
  const text =
    going.length === 0
      ? `Choose where to remove it from. ${UNDO}`
      : [
          `${list.format(going.map((s) => s.agent.name))} will no longer have it${where}.`,
          UNDO,
          gone && 'After that, Winch cannot bring it back.',
          going.some((s) => isRemote(s.cell.definition ?? null)) && 'A sign-in to a remote server is not removed or restored by Winch.',
        ]
          .filter(Boolean)
          .join(' ')
  const title = `Remove ${row.name}?`
  const files = [...Map.groupBy(going, (s) => s.cell.file ?? '')]
  return (
    <AlertDialog open onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader className="min-w-0">
          <AlertDialogTitle className="max-w-full truncate" title={title}>{title}</AlertDialogTitle>
          <AlertDialogDescription className="wrap-anywhere">{text}</AlertDialogDescription>
        </AlertDialogHeader>
        {choices.length > 1 && (
          <div className="flex flex-col gap-2">
            {choices.map(({ agent }) => (
              <label key={agent.id} className="flex items-start gap-2">
                <Checkbox className="mt-0.5" checked={ids.includes(agent.id)} onCheckedChange={(on) => setTicked(on ? [...ids, agent.id] : ids.filter((id) => id !== agent.id))} />
                {agent.name}
              </label>
            ))}
          </div>
        )}
        {going.length > 0 && (
          // One light frame per file, so that what is listed reads as what goes and not as a command that will run.
          <div className="flex min-w-0 flex-col gap-2 text-xs text-muted-foreground">
            <span id="servers-to-remove">Server to remove (1)</span>
            <div className="scroll-fade-b flex max-h-[40vh] flex-col gap-3 overflow-y-auto" role="group" aria-labelledby="servers-to-remove">
              {files.map(([file, own]) => (
                <div key={file} className="flex flex-col gap-1.5">
                  <ul className="rounded-lg border" aria-label={`From ${short(file)}`}>
                    {own.map((slot) => (
                      <li key={slot.agent.id} className="flex flex-col gap-0.5 border-b px-3 py-2 wrap-anywhere last:border-b-0">
                        <span className="font-mono text-foreground">{row.name}</span>
                        <span>{kindText(slot)}</span>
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
        )}
        <AlertDialogFooter>
          <AlertDialogCancel size="lg">Cancel</AlertDialogCancel>
          <AlertDialogAction size="lg" disabled={busy || going.length === 0} onClick={() => onRemove(ids)}>
            Remove
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
