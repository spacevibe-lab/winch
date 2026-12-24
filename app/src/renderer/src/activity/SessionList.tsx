import { ChevronRight, CircleHelp, CirclePause, CircleStop, Clock, Coins, FolderGit2, LoaderCircle, MessageCircleQuestion, SquareTerminal } from 'lucide-react'
import { cn } from 'cn'
import { AgentMark } from '@/components/agent-mark'
import { ACTIONS, ROW_ACTIONS, RowAction, Short } from '../equipment/cells'
import { costText, longSpan, projectText, shortSpan, STATE_ORDER, type OpenState, type SessionRow } from './activity-rows'
import { GroupedList } from './GroupedList'

const STATE = 'w-24 shrink-0'
const NOW = 'hidden w-48 shrink-0 @[760px]/list:flex'
const OPEN = 'w-14 shrink-0'
const COST = 'hidden w-18 shrink-0 @[520px]/list:block'
const ACTS = cn(ACTIONS, 'w-14')

export const STATE_TITLE: Record<OpenState, string> = { waiting: 'Waiting for you', running: 'Running', idle: 'Idle', unmeasurable: 'Unmeasurable' }
const NOTE: Partial<Record<OpenState, string>> = { waiting: 'answer in the terminal', unmeasurable: 'running or waiting, the log does not say' }

export const STATE_ICON: Record<OpenState, typeof Clock> = { waiting: MessageCircleQuestion, running: LoaderCircle, idle: CirclePause, unmeasurable: CircleHelp }
export const STATE_INK: Record<OpenState, string> = { waiting: 'text-warn', running: 'text-ok', idle: 'text-muted-foreground', unmeasurable: 'text-muted-foreground' }

export function AgentLogo({ id, name, className }: { id: string; name: string; className?: string }) {
  return (
    <span role="img" aria-label={name} title={name} className={cn('grid size-8 shrink-0 place-items-center rounded-lg bg-tile text-foreground [&_svg]:size-4', className)}>
      <AgentMark id={id} name={name} />
    </span>
  )
}

function StateCell({ row }: { row: SessionRow }) {
  const Icon = STATE_ICON[row.state]
  const wrote = row.session.lastWriteAgoMs
  const say = {
    waiting: { text: 'Waiting', hint: wrote === null ? 'Waiting for you' : `Waiting for you for ${longSpan(wrote)}` },
    running: { text: 'Running', hint: row.session.stateReason },
    idle: { text: wrote === null ? 'Idle' : shortSpan(wrote), hint: wrote === null ? 'Idle' : `Idle, last wrote to its log ${longSpan(wrote)} ago` },
    unmeasurable: { text: 'n/a', hint: `Unmeasurable: ${row.session.stateReason}` },
  }[row.state]
  return (
    <span className={STATE}>
      <Short icon={<Icon className={STATE_INK[row.state]} />} hint={say.hint} muted={row.state === 'idle' || row.state === 'unmeasurable'}>{say.text}</Short>
    </span>
  )
}

export function SessionList({ rows, selected, agentName, short, busy, onSelect, onStop }: {
  rows: SessionRow[]
  selected: string | null
  agentName: (id: string) => string
  short: (text: string) => string
  busy: boolean
  onSelect: (key: string | null) => void
  onStop: (row: SessionRow) => void
}) {
  const groups = STATE_ORDER.map((state) => ({ title: STATE_TITLE[state], note: NOTE[state], rows: rows.filter((r) => r.state === state) })).filter((g) => g.rows.length > 0)
  const head = (
    <>
      <span className="min-w-0 flex-1">Session</span>
      <span className={STATE}>State</span>
      <span className={NOW}>Now</span>
      <span className={OPEN}>Open</span>
      <span className={COST}>Est. cost</span>
      <span className={ACTS} />
    </>
  )
  return (
    <GroupedList label="Sessions" head={head} groups={groups} selected={selected} onSelect={onSelect}>
      {(row) => {
        const { session: s, title } = row
        const now = row.now && short(row.now)
        return (
          <>
            <span className="flex min-w-0 flex-1 items-center gap-3">
              <AgentLogo id={s.cli} name={agentName(s.cli)} />
              <span className="flex min-w-0 flex-col">
                <span className="truncate font-medium" title={title}>{title}</span>
                <span className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
                  {s.project && <FolderGit2 className="size-3 shrink-0" strokeWidth={1.75} aria-hidden />}
                  <span className="truncate" title={s.project ?? undefined}>{projectText(s)}</span>
                  {now && <span className="truncate font-mono @[760px]/list:hidden" title={now}> · {now}</span>}
                </span>
              </span>
            </span>
            <StateCell row={row} />
            <span className={cn(NOW, 'items-center gap-1.5')} title={now ?? undefined}>
              {now && (
                <>
                  <SquareTerminal className="size-3.5 shrink-0 text-muted-foreground" strokeWidth={1.75} aria-hidden />
                  <span className="truncate font-mono text-xs">{now}</span>
                </>
              )}
            </span>
            <span className={OPEN}>
              <Short icon={<Clock />} hint={s.ageMs === null ? 'Its start is not known' : `Open for ${longSpan(s.ageMs)}`} muted={s.ageMs === null}>{s.ageMs === null ? 'n/a' : shortSpan(s.ageMs)}</Short>
            </span>
            <span className={COST}>
              <Short icon={<Coins />} hint={s.cost ? 'Estimated at API rates, not what a subscription charges' : (s.costNote ?? 'Its cost is not known')} muted={!s.cost}>{s.cost ? costText(s.cost.usd) : 'n/a'}</Short>
            </span>
            <span className={cn(ACTS, ROW_ACTIONS)}>
              {!row.stopBlocked && <RowAction label={`Stop ${title}…`} hint={`Stop… · pid ${s.pid}`} icon={<CircleStop className="text-destructive" />} busy={busy} onClick={() => onStop(row)} />}
              <ChevronRight className="size-3.5" strokeWidth={1.75} aria-hidden />
            </span>
          </>
        )
      }}
    </GroupedList>
  )
}
