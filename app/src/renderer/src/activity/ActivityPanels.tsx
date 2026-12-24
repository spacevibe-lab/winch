import type { ReactNode } from 'react'
import { CircleStop } from 'lucide-react'
import { cn } from 'cn'
import { Button } from '@/components/ui/button'
import { PanelFrame } from '../equipment/PanelFrame'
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

export function FailurePanel({ row, agent, now, short, onClose }: { row: FailureRow; agent: string; now: Date; short: (text: string) => string; onClose: () => void }) {
  const f = row.failure
  const ago = (iso: string | null) => (iso ? `${longSpan(msSince(iso, now))} ago` : 'Not known')
  return (
    <PanelFrame name={row.name} mono busy={false} onClose={onClose}>
      <pre className="max-h-48 w-full overflow-y-auto rounded-lg border bg-card p-3 font-mono text-xs wrap-anywhere whitespace-pre-wrap">{short(f.title)}</pre>
      <dl className="flex flex-col gap-3">
        <Field label="Last error">
          <span className="whitespace-pre-wrap">{short(f.reason)}</span>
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
