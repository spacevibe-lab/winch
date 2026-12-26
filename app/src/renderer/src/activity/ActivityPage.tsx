import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { CircleCheck, CircleHelp, CirclePause, LoaderCircle, MessageCircleQuestion, Search, SquareTerminal, TriangleAlert, Webhook } from 'lucide-react'
import { toast } from 'sonner'
import type { CoreFailure } from '@shared/methods'
import type { InventoryHook, RegistryAgent } from '@shared/wire'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import { Chip } from '@/components/ui/chip'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group'
import { Segmented } from '@/components/ui/segmented'
import { MetricTabs, type Metric } from '../equipment/MetricTabs'
import { NoMatch, Note } from '../equipment/page-parts'
import {
  costSummary,
  countFailures,
  countSessions,
  failureRows,
  filterFailures,
  filterSessions,
  missingSessions,
  projectsOf,
  sessionRows,
  shortSpan,
  type FailureFilter,
  type SessionFilter,
  type SessionRow,
} from './activity-rows'
import { FailurePanel, SessionPanel } from './ActivityPanels'
import { FailureList } from './FailureList'
import { SessionList } from './SessionList'
import { StopDialog } from './StopDialog'
import { activityWithout, idsOf } from '../switched-off'
import { useActivity } from './use-activity'

const either = new Intl.ListFormat('en', { type: 'disjunction' })
const NO_HOOKS: InventoryHook[] = []

const icon = (Icon: typeof CircleHelp, ink = '') => <Icon className={`size-3.5 shrink-0 ${ink}`} strokeWidth={1.75} aria-hidden />

let stopRunning: string | null = null // the row being stopped, also while the page is closed and opened again: one Stop at a time

type View = 'sessions' | 'failures'

// The Activity page (LB7): which sessions are open and what each one does, and which commands and hooks failed. Its
// one action is Stop.
export function ActivityPage({ start = null, agents, off, hooks = NO_HOOKS, now, home }: { start?: string | null; agents: RegistryAgent[]; off: RegistryAgent[]; hooks?: InventoryHook[]; now: Date; home: string | null }) {
  const { report: whole, error, refresh } = useActivity()
  const report = useMemo(() => whole && activityWithout(whole, idsOf(off)), [whole, off])
  const [view, setView] = useState<View>('sessions')
  const [sessionFilter, setSessionFilter] = useState<SessionFilter>('all')
  const [failureFilter, setFailureFilter] = useState<FailureFilter>('all')
  const [project, setProject] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<string | null>(start)
  const [asking, setAsking] = useState<string | null>(null) // the session the Stop dialog was opened for
  const [stopping, setStopping] = useState(false)

  const claudeOff = off.some((a) => a.id === 'claude') // only its logs name failed hooks
  const agentName = (id: string) => agents.find((a) => a.id === id)?.name ?? id
  const short = useMemo(() => (text: string) => (home ? text.replaceAll(`${home}/`, '~/') : text), [home])
  const sessions = useMemo(() => (report ? sessionRows(report, short) : []), [report, short])
  const failures = useMemo(() => (report ? failureRows(report, hooks, short) : []), [report, hooks, short])
  const shownSessions = filterSessions(sessions, sessionFilter, project, query)
  const shownFailures = filterFailures(failures, failureFilter, project, query)
  const session = view === 'sessions' ? shownSessions.find((r) => r.key === selected) : undefined
  const failure = view === 'failures' ? shownFailures.find((r) => r.key === selected) : undefined
  const toStop = sessions.find((r) => r.key === asking && r.stopBlocked === null)
  // A session can end under an open dialog, or be opened in a second process; the dialog must not come back later.
  useEffect(() => {
    if (asking && !toStop) setAsking(null)
  }, [asking, toStop])

  const clear = () => {
    setSessionFilter('all')
    setFailureFilter('all')
    setProject(null)
    setQuery('')
  }
  const show = (next: View) => {
    clear()
    setSelected(null)
    setView(next)
  }

  const stop = async ({ key, session: s, title }: SessionRow) => {
    setAsking(null)
    if (stopRunning) {
      if (stopRunning === key) toast(`Winch is already stopping ${title}`)
      else toast.warning(`${title} was not stopped`, { description: 'Winch is still stopping another session. Try again in a moment.' })
      return
    }
    stopRunning = key
    setStopping(true)
    try {
      const { exited } = await window.winch.call<{ exited: boolean }>('activity.stop', { cli: s.cli, id: s.id })
      if (exited) toast(`Stopped ${title}`)
      else toast.warning(`${title} is still running`, { description: `Winch asked pid ${s.pid} to end, and it had not after 3 seconds.` })
    } catch (failure) {
      toast.error((failure as Partial<CoreFailure>)?.message ?? 'Winch could not reach its core.', { description: title })
    } finally {
      stopRunning = null
      await refresh()
      setStopping(false)
    }
  }

  const unseen = report && missingSessions(report)
  const s = countSessions(sessions)
  const f = countFailures(failures)
  const sessionMetrics: Metric[] = [
    { key: 'all', label: 'Open sessions', short: 'Open', value: s.all },
    { key: 'waiting', label: 'Waiting for you', short: 'Waiting', value: s.waiting, hint: s.longestWait === null ? undefined : shortSpan(s.longestWait), icon: icon(MessageCircleQuestion, 'text-warn') },
    { key: 'running', label: 'Running', value: s.running, icon: icon(LoaderCircle, 'text-ok') },
    { key: 'idle', label: 'Idle', value: s.idle, icon: icon(CirclePause) },
    { key: 'unmeasurable', label: 'Unmeasurable', short: 'n/a', value: s.unmeasurable, icon: icon(CircleHelp) },
  ]
  const failureMetrics: Metric[] = [
    { key: 'all', label: 'All failures', value: f.all },
    { key: 'failing', label: 'Still failing', value: f.failing, icon: icon(TriangleAlert, 'text-warn') },
    { key: 'passed', label: 'Passed since', short: 'Passed', value: f.passed, icon: icon(CircleCheck, 'text-ok') },
    { key: 'command', label: 'Commands', value: f.command, icon: icon(SquareTerminal) },
    ...(claudeOff ? [] : [{ key: 'hook', label: 'Hooks', value: f.hook, hint: 'Claude Code only', icon: icon(Webhook) }]),
  ]
  const projects = projectsOf(view === 'sessions' ? sessions.map((r) => r.session.project) : failures.flatMap((r) => r.failure.projects))
  const total = view === 'sessions' ? s.all : f.all

  const body: ReactNode =
    total === 0 ? (
      <p className="text-muted-foreground">
        {view === 'sessions'
          ? unseen ? 'No Claude Code session is open.' : `No session is open. A ${either.format(agents.map((a) => a.name))} session shows here from the moment it starts.`
          : `No failed commands in the logs of the last 14 days. A command${claudeOff ? '' : ' or a Claude Code hook'} that fails in a session shows here.`}
      </p>
    ) : (
      <>
        {view === 'sessions' ? (
          <MetricTabs metrics={sessionMetrics} selected={sessionFilter} onSelect={(key) => setSessionFilter(key as SessionFilter)} />
        ) : (
          <MetricTabs metrics={failureMetrics} selected={failureFilter} onSelect={(key) => setFailureFilter(key as FailureFilter)} />
        )}
        <div className="flex items-center gap-2">
          <InputGroup size="lg" className="w-auto flex-1">
            <InputGroupAddon>
              <Search strokeWidth={1.75} />
            </InputGroupAddon>
            <InputGroupInput aria-label={`Filter ${view}`} placeholder={`Filter ${view}`} value={query} onChange={(e) => setQuery(e.target.value)} />
          </InputGroup>
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Chip size="lg" pressed={project !== null} menu>
                  {project ?? 'Project'}
                </Chip>
              }
            />
            <DropdownMenuContent align="end" className="w-auto min-w-44">
              <DropdownMenuItem onClick={() => setProject(null)}>Any project</DropdownMenuItem>
              {projects.map(({ name, count }) => (
                <DropdownMenuItem key={name} onClick={() => setProject(name)}>
                  {name}
                  <span className="ml-auto pl-4 text-muted-foreground tabular-nums">{count}</span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        {view === 'sessions' && shownSessions.length > 0 && (
          <SessionList rows={shownSessions} selected={selected} agentName={agentName} busy={stopping} onSelect={setSelected} onStop={(r) => setAsking(r.key)} />
        )}
        {view === 'failures' && shownFailures.length > 0 && (
          <FailureList rows={shownFailures} selected={selected} agentName={agentName} now={now} onSelect={setSelected} />
        )}
        {(view === 'sessions' ? shownSessions : shownFailures).length === 0 && <NoMatch noun={view === 'sessions' ? 'session' : 'failure'} onClear={clear} />}
      </>
    )

  return (
    <>
      <PageHeader page="activity" />
      <div className="@container relative flex min-h-0 flex-1">
        <div className="min-w-0 flex-1 overflow-y-auto px-6 pt-6 pb-8">
          <div className="mx-auto w-full max-w-260">
            {!report ? (
              error ? (
                <Note title="Activity could not be read" text={error} action={{ label: 'Try Again', run: () => void refresh() }} />
              ) : (
                <Note title="Reading activity…" />
              )
            ) : (
              <div className="flex flex-col gap-5">
                <div className="flex items-start justify-between gap-4">
                  <div className="flex min-w-0 flex-col gap-1 tabular-nums">
                    <h1 className="text-xl font-medium">Activity</h1>
                    <p className="text-muted-foreground">{view === 'sessions' ? costSummary(sessions) : 'Failed commands and hooks in the logs of the last 14 days'}</p>
                  </div>
                  <Segmented
                    label="View"
                    className="w-56 shrink-0 tabular-nums"
                    value={view}
                    onChange={show}
                    options={[
                      { value: 'sessions', label: `Sessions ${s.all}` },
                      { value: 'failures', label: `Failures ${f.all}` },
                    ]}
                  />
                </div>
                {error && (
                  <div className="flex items-center gap-3">
                    <p className="text-destructive-text">This list may be out of date. {error}</p>
                    <Button variant="outline" onClick={() => void refresh()}>
                      Try Again
                    </Button>
                  </div>
                )}
                {view === 'sessions' && unseen && <p className="text-warn-text">Codex sessions may be missing here. {unseen}</p>}
                {body}
              </div>
            )}
          </div>
        </div>
        {(session || failure) && <div className="absolute inset-0 z-20 bg-scrim @[920px]:hidden" aria-hidden onClick={(e) => e.detail < 2 && setSelected(null)} />}
        {session && <SessionPanel row={session} agent={agentName(session.session.cli)} short={short} busy={stopping} onClose={() => setSelected(null)} onStop={() => setAsking(session.key)} />}
        {failure && <FailurePanel row={failure} agent={agentName(failure.failure.cli)} now={now} short={short} onClose={() => setSelected(null)} />}
        {toStop && <StopDialog row={toStop} agent={agentName(toStop.session.cli)} busy={stopping} onClose={() => setAsking(null)} onStop={() => void stop(toStop)} />}
      </div>
    </>
  )
}
