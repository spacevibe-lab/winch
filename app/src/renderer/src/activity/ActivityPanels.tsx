import { useState, type ReactNode } from 'react'
import { CircleStop, ClipboardCopy } from 'lucide-react'
import { toast } from 'sonner'
import type { CoreFailure } from '@shared/methods'
import type { ActivityCommand, ActivityFailure } from '@shared/wire'
import { cn } from 'cn'
import { Button } from '@/components/ui/button'
import { PanelFrame } from '../equipment/PanelFrame'
import { copyText } from '../settings/copy-text'
import { costText, longSpan, msSince, projectText, type FailureRow, type SessionRow } from './activity-rows'
import { sessionsText, SINCE_HINT, timesText } from './FailureList'
import { STATE_ICON, STATE_INK, STATE_TITLE } from './SessionList'

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-2xs font-medium text-muted-foreground">{label}</dt>
      <dd className="wrap-anywhere">{children}</dd>
    </div>
  )
}

const list = new Intl.ListFormat('en', { type: 'conjunction' })
const WAITING = 'Answer in the terminal. Winch only shows that it is waiting.'

export function SessionPanel({ row, agent, short, busy, onClose, onStop }: { row: SessionRow; agent: string; short: (text: string) => string; busy: boolean; onClose: () => void; onStop: () => void }) {
  const { session: s, state, title } = row
  const Icon = STATE_ICON[state]
  return (
    <PanelFrame name={title} busy={busy} onClose={onClose}>
      <section className="flex flex-col gap-1">
        <h3 className="flex items-center gap-1.5 font-medium">
          <Icon className={cn('size-3.5 shrink-0', STATE_INK[state])} strokeWidth={1.75} aria-hidden />
          {STATE_TITLE[state]}
        </h3>
        <p className="text-muted-foreground">{state === 'waiting' ? WAITING : s.stateReason}</p>
      </section>
      <dl className="flex flex-col gap-3">
        <Field label="Agent">{agent}</Field>
        <Field label="Project">{projectText(s)}</Field>
        {state !== 'waiting' && s.currentTool && (
          <Field label="Now">
            {s.currentTool.name}
            {s.currentTool.target && <span className="mt-0.5 block font-mono text-xs whitespace-pre-wrap">{short(s.currentTool.target)}</span>}
          </Field>
        )}
        <Field label="Open for">{s.ageMs === null ? 'Not known' : longSpan(s.ageMs)}</Field>
        {s.lastWriteAgoMs !== null && <Field label="Last wrote to its log">{longSpan(s.lastWriteAgoMs)} ago</Field>}
        <Field label="Estimated cost">
          {s.cost ? costText(s.cost.usd) : 'Not known'}
          <span className="block text-xs text-muted-foreground">{s.costNote ?? 'At API rates, not what a subscription charges'}</span>
        </Field>
      </dl>
      <section className="flex flex-col items-start gap-2 border-t pt-5">
        {row.stopBlocked === null ? (
          <>
            <p className="text-xs text-muted-foreground">Ends the process with pid {s.pid}. You cannot undo this.</p>
            <Button variant="destructive" className="text-destructive-text" disabled={busy} onClick={onStop}>
              <CircleStop strokeWidth={1.75} />
              Stop…
            </Button>
          </>
        ) : (
          <p className="text-xs text-muted-foreground">{row.stopBlocked}</p>
        )}
      </section>
    </PanelFrame>
  )
}

// The title in the panel is a short form, so the whole command is asked for on the click. The core never sends a password
// it recognizes (S-R3), so the toast says when the copy is not what ran.
function CopyCommand({ failure }: { failure: ActivityFailure }) {
  const [busy, setBusy] = useState(false)
  const copy = async () => {
    setBusy(true)
    try {
      const { command, masked } = await window.winch.call<ActivityCommand>('activity.command', { cli: failure.cli, kind: failure.kind, key: failure.key })
      if (!copyText(command)) toast.error('Winch could not write to the clipboard.', { description: 'Try again.' })
      else if (masked) toast.warning('Command copied without its password', { description: 'Put the real value in place of each ••• before you run it.' })
      else toast('Command copied')
    } catch (error) {
      toast.error('The command was not copied', { description: (error as Partial<CoreFailure>)?.message ?? 'Winch could not reach its core.' })
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="flex flex-col items-start gap-2">
      <Button variant="outline" disabled={busy} onClick={() => void copy()}>
        <ClipboardCopy strokeWidth={1.75} />
        Copy Command
      </Button>
      <p className="text-xs text-muted-foreground">Copies the last run in full. Passwords Winch recognizes are copied as •••, but it can miss one.</p>
    </div>
  )
}

export function FailurePanel({ row, agent, now, short, onClose }: { row: FailureRow; agent: string; now: Date; short: (text: string) => string; onClose: () => void }) {
  const f = row.failure
  const ago = (iso: string | null) => (iso ? `${longSpan(msSince(iso, now))} ago` : 'Not known')
  return (
    <PanelFrame name={row.name} mono busy={false} onClose={onClose}>
      <pre className="max-h-48 w-full overflow-y-auto rounded-lg border bg-card p-3 font-mono text-xs wrap-anywhere whitespace-pre-wrap">{short(f.title)}</pre>
      <CopyCommand key={row.key} failure={f} />
      <dl className="flex flex-col gap-3">
        <Field label="Last error">
          <span className="whitespace-pre-wrap">{row.reason}</span>
          {f.exit !== null && <span className="block text-xs text-muted-foreground">Exit code {f.exit}</span>}
        </Field>
        {f.hook && (
          <Field label="Hook">
            Runs on <span className="font-mono text-xs">{f.hook.event}</span>
          </Field>
        )}
        <Field label="Agent">{agent}</Field>
        <Field label="Failed">
          {timesText(f.count)} in {sessionsText(f.sessions)}
        </Field>
        {f.projects.length > 0 && <Field label={f.projects.length === 1 ? 'Project' : 'Projects'}>{list.format(f.projects)}</Field>}
        <Field label="First failure">{ago(f.first)}</Field>
        <Field label="Last failure">{ago(f.last)}</Field>
        <Field label="Passed since">{f.laterPass ? ago(f.laterPass) : SINCE_HINT[row.since]}</Field>
      </dl>
    </PanelFrame>
  )
}
