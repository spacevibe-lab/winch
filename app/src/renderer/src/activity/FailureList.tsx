import { ChevronRight, CircleCheck, CircleHelp, Clock, MessagesSquare, Repeat, SquareTerminal, TriangleAlert, Webhook } from 'lucide-react'
import { cn } from 'cn'
import { ACTIONS, compact, ROW_ACTIONS, Short } from '../equipment/cells'
import { longSpan, msSince, shortSpan, type FailureRow } from './activity-rows'
import { GroupedList } from './GroupedList'
import { AgentLogo } from './SessionList'

const AGENT = 'w-10 shrink-0'
const TIMES = 'w-14 shrink-0'
const SESSIONS = 'hidden w-14 shrink-0 @[760px]/list:block'
const LAST = 'hidden w-14 shrink-0 @[520px]/list:block'
const SINCE = 'w-18 shrink-0'
const ACTS = cn(ACTIONS, 'w-6')

export const SINCE_HINT = { failing: 'No later run passed in the logs', unknown: 'The logs do not say whether a hook passed later', passed: '' }

export const timesText = (n: number) => (`${n} ${n === 1 ? 'time' : 'times'}`)
export const sessionsText = (n: number) => `${n} ${n === 1 ? 'session' : 'sessions'}`

export function FailureList({ rows, selected, agentName, short, now, onSelect }: {
  rows: FailureRow[]
  selected: string | null
  agentName: (id: string) => string
  short: (text: string) => string
  now: Date
  onSelect: (key: string | null) => void
}) {
  const groups = [
    { title: 'Still failing', rows: rows.filter((r) => r.since === 'failing') },
    { title: 'Hooks', note: 'the logs do not say whether one passed later', rows: rows.filter((r) => r.since === 'unknown') },
    { title: 'Passed since', rows: rows.filter((r) => r.since === 'passed') },
  ].filter((g) => g.rows.length > 0)
  const head = (
    <>
      <span className="min-w-0 flex-1">Command</span>
      <span className={AGENT}>Agent</span>
      <span className={TIMES}>Times</span>
      <span className={SESSIONS}>Sessions</span>
      <span className={LAST}>Last</span>
      <span className={SINCE}>Since</span>
      <span className={ACTS} />
    </>
  )
  return (
    <GroupedList label="Failures" head={head} groups={groups} selected={selected} onSelect={onSelect}>
      {(row) => {
        const f = row.failure
        const Icon = f.kind === 'hook' ? Webhook : SquareTerminal
        const passed = f.laterPass === null ? null : msSince(f.laterPass, now)
        return (
          <>
            <span className="flex min-w-0 flex-1 items-center gap-3">
              <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-tile text-muted-foreground" role="img" aria-label={f.kind === 'hook' ? 'Hook' : 'Command'}>
                <Icon className="size-4" strokeWidth={1.75} />
              </span>
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="truncate font-mono text-xs" title={row.name}>{row.name}</span>
                <span className="truncate text-xs text-muted-foreground" title={short(f.reason)}>{short(f.reason)}</span>
              </span>
            </span>
            <span className={AGENT}>
              <AgentLogo id={f.cli} name={agentName(f.cli)} className="size-6 rounded-md [&_svg]:size-3.5" />
            </span>
            <span className={TIMES}>
              <Short icon={<Repeat />} hint={`Failed ${timesText(f.count)}`}>{compact.format(f.count)}</Short>
            </span>
            <span className={SESSIONS}>
              <Short icon={<MessagesSquare />} hint={`In ${sessionsText(f.sessions)}`}>{compact.format(f.sessions)}</Short>
            </span>
            <span className={LAST}>
              <Short icon={<Clock />} hint={f.last ? `Last failed ${longSpan(msSince(f.last, now))} ago` : 'The logs do not say when'} muted={!f.last}>{f.last ? shortSpan(msSince(f.last, now)) : 'n/a'}</Short>
            </span>
            <span className={SINCE}>
              {row.since === 'unknown' ? (
                <Short icon={<CircleHelp />} hint={SINCE_HINT.unknown} muted>n/a</Short>
              ) : passed === null ? (
                <Short icon={<TriangleAlert className="text-warn" />} hint={SINCE_HINT.failing}>Failing</Short>
              ) : (
                <Short icon={<CircleCheck className="text-ok" />} hint={`Passed ${longSpan(passed)} ago, after its last failure`}>{shortSpan(passed)}</Short>
              )}
            </span>
            <span className={cn(ACTS, ROW_ACTIONS)}>
              <ChevronRight className="size-3.5" strokeWidth={1.75} aria-hidden />
            </span>
          </>
        )
      }}
    </GroupedList>
  )
}
